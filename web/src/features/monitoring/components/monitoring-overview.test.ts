import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { RunRow } from "@/features/pipelines/server/queries";
import { VIEW_PERMISSIONS } from "@/server/auth/permissions";
import { platformResources } from "@/server/platform";

import { MonitoringOverview } from "./monitoring-overview";

const { requireView, listRecentRuns, getQueueDepth, getJobRuns, listProjectAlarms, serving } = vi.hoisted(() => ({
  serving: { readNetworkMeta: vi.fn(), readQualityDocuments: vi.fn(), readRunsSnapshot: vi.fn() },
  requireView: vi.fn(),
  listRecentRuns: vi.fn(),
  getQueueDepth: vi.fn(),
  getJobRuns: vi.fn(),
  listProjectAlarms: vi.fn(),
}));

vi.mock("@/server/serving", () => serving);
vi.mock("@/server/auth/session", () => ({ requireView }));
vi.mock("@/features/pipelines/server/queries", () => ({ listRecentRuns }));
vi.mock("@/server/integrations/sqs", () => ({ getQueueDepth }));
vi.mock("@/server/integrations/glue", () => ({ getJobRuns }));
vi.mock("@/server/integrations/cloudwatch", () => ({ listProjectAlarms }));
vi.mock("./run-duration-chart", () => ({ RunDurationChart: () => "Gráfico de duraciones" }));

const finishedRun: RunRow = {
  id: "ingestion-fixture",
  pipeline: "redcl_daily_sweep",
  pipelineName: "Ingesta",
  status: "succeeded",
  trigger: "schedule",
  startedAt: new Date("2026-12-07T07:00:00Z"),
  finishedAt: new Date("2026-12-07T07:02:00Z"),
  stats: {},
  error: null,
};
const sourceError = new Error("internal dependency details");

async function renderOverview() {
  return renderToStaticMarkup(await MonitoringOverview());
}

describe("Monitoring overview", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    requireView.mockResolvedValue({});
    serving.readRunsSnapshot.mockResolvedValue({ runs: [] });
    serving.readNetworkMeta.mockResolvedValue(null);
    serving.readQualityDocuments.mockResolvedValue([]);
    getQueueDepth.mockImplementation(async (queue: string) => (
      queue === platformResources.routesDlq ? { visible: 0, inFlight: 0 } : { visible: 4, inFlight: 2 }
    ));
    listRecentRuns.mockResolvedValue([finishedRun]);
    listProjectAlarms.mockResolvedValue([]);
    getJobRuns.mockResolvedValue([{
      Id: "glue-fixture",
      JobRunState: "SUCCEEDED",
      ExecutionTime: 42,
      DPUSeconds: 84,
      ExecutionClass: "FLEX",
    }]);
  });

  it("keeps other monitoring data visible when CloudWatch fails", async () => {
    const cloudWatchError = new Error("AccessDenied: arn:aws:iam::123456789012:role/rsd-web");
    listProjectAlarms.mockRejectedValue(cloudWatchError);
    const html = await renderOverview();
    expect(html).toContain("Estado de las alarmas no disponible.");
    expect(html).not.toContain("No hay alarmas del proyecto.");
    expect(html).toContain("SUCCEEDED");
    expect(html).toContain("4 · 2");
    expect(html).toContain("Gráfico de duraciones");
    expect(html).not.toMatch(/AccessDenied|arn:aws|123456789012/);
  });

  it("keeps the live metrics and job history when the ingestion history read fails", async () => {
    listRecentRuns.mockRejectedValue(sourceError);
    const logError = vi.spyOn(console, "error").mockImplementation(() => {});
    let html: string;
    try {
      html = await renderOverview();
    } finally {
      logError.mockRestore();
    }
    expect(html).toContain("No se pudo leer el historial de ingestas.");
    expect(html).not.toContain("Aún no hay ingestas terminadas.");
    expect(html).toContain("4 · 2");
    expect(html).toContain(">0</dd>");
    expect(html).toContain("SUCCEEDED");
    expect(html).not.toContain(sourceError.message);
  });

  it("shows the live data and ingestion chart when Glue fails without implying it has no runs", async () => {
    getJobRuns.mockRejectedValue(sourceError);
    const html = await renderOverview();
    expect(html).toContain("No se pudo leer el historial de Glue.");
    expect(html).not.toContain("Sin ejecuciones");
    expect(html).not.toContain("Últimas 0 ejecuciones");
    expect(html).toContain("Gráfico de duraciones");
    expect(html).toContain("4 · 2");
    expect(html).toContain(">0</dd>");
    expect(html).not.toContain(sourceError.message);
  });

  it.each([
    [platformResources.routesQueue, "No se pudo leer la cola de ingesta.", ">0</dd>"],
    [platformResources.routesDlq, "No se pudo leer la DLQ.", "4 · 2"],
  ])("marks only the failed queue %s as unavailable", async (failedQueue, message, workingQueue) => {
    const readQueue = getQueueDepth.getMockImplementation()!;
    getQueueDepth.mockImplementation((queue: string) => (
      queue === failedQueue ? Promise.reject(sourceError) : readQueue(queue)
    ));
    const html = await renderOverview();
    expect(html).toContain(message);
    expect(html).toContain(workingQueue);
    expect(html).toContain("SUCCEEDED");
    expect(html).toContain("Gráfico de duraciones");
  });

  it("keeps successful zero counts and empty histories distinct from read errors", async () => {
    getQueueDepth.mockResolvedValue({ visible: 0, inFlight: 0 });
    listRecentRuns.mockResolvedValue([]);
    getJobRuns.mockResolvedValue([]);
    const html = await renderOverview();
    expect(html).toContain("0 · 0");
    expect(html).toContain(">0</dd>");
    expect(html).toContain("Aún no hay ingestas terminadas.");
    expect(html).toContain("Aún no hay ejecuciones de Glue.");
    expect(html).toContain("No hay alarmas del proyecto.");
    expect(html).not.toContain("No se pudo leer");
  });

  it("keeps dependency health apart from data freshness", async () => {
    serving.readNetworkMeta.mockResolvedValue({ builtAt: "2020-01-01T00:00:00Z" });
    serving.readQualityDocuments.mockRejectedValue(sourceError);
    const logError = vi.spyOn(console, "error").mockImplementation(() => {});
    let html: string;
    try {
      html = await renderOverview();
    } finally {
      logError.mockRestore();
    }
    expect(html).toContain("Respuesta parcial");
    expect(html).toContain("Desactualizado");
    expect(html).toContain("Desconocido");
    expect(html).toContain("4 · 2");
    expect(html).not.toContain(sourceError.message);
  });

  it("leaves authorization failures outside the partial read handling", async () => {
    requireView.mockRejectedValue(sourceError);
    await expect(renderOverview()).rejects.toBe(sourceError);
    expect(requireView).toHaveBeenCalledWith(VIEW_PERMISSIONS.monitoring);
    expect(getQueueDepth).not.toHaveBeenCalled();
    expect(getJobRuns).not.toHaveBeenCalled();
    expect(listProjectAlarms).not.toHaveBeenCalled();
    expect(listRecentRuns).not.toHaveBeenCalled();
    expect(serving.readRunsSnapshot).not.toHaveBeenCalled();
  });
});
