import { renderToStaticMarkup } from "react-dom/server";
import { createElement, Fragment } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { VIEW_PERMISSIONS } from "@/server/auth/permissions";

import { SourcesOverview } from "./sources-overview";

const { requireView, readRunsSnapshot } = vi.hoisted(() => ({
  requireView: vi.fn(),
  readRunsSnapshot: vi.fn(),
}));

vi.mock("@/server/auth/session", () => ({ requireView }));
vi.mock("@/server/serving", () => ({
  readRunsSnapshot,
  readRuns: async () => (await readRunsSnapshot())?.runs ?? [],
}));

async function renderOverview() {
  return renderToStaticMarkup(createElement(Fragment, null, await SourcesOverview()));
}

const run = {
  id: "sweep",
  pipeline: "redcl_daily_sweep",
  status: "succeeded",
  trigger: "schedule",
  startedAt: "2026-12-07T07:00:00Z",
  finishedAt: "2026-12-07T07:02:00Z",
  stats: { failedRoutes: [] },
  error: null,
};

describe("Sources overview", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    requireView.mockResolvedValue({ permissions: [] });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it.each([
    ["the read fails", () => Promise.reject(new Error("internal dependency details"))],
    ["the file does not exist", async () => null],
    ["the document has no run list", async () => ({})],
    ["a run is malformed", async () => ({ runs: [{ ...run, startedAt: "not a date" }] })],
    ["a run has no statistics", async () => ({ runs: [{ ...run, stats: null }] })],
  ])("keeps the catalog and marks the history unknown when %s", async (_, read) => {
    readRunsSnapshot.mockImplementation(read);
    const html = await renderOverview();

    expect(html).toContain("Red Movilidad (red.cl)");
    expect(html).toContain("conocerecorrido");
    expect(html).toContain("Desconocida: no se pudo leer el historial publicado");
    expect(html).toContain("Estado desconocido: no se pudo leer el historial publicado.");
    expect(html).not.toContain("sin ejecuciones");
    expect(html).not.toContain("No hay ejecuciones registradas");
    expect(html).not.toContain("Sin problemas");
    expect(html).not.toContain("internal dependency details");
    expect(html).not.toContain("<table");
  });

  it("keeps a successfully read empty history distinct from a failure", async () => {
    readRunsSnapshot.mockResolvedValue({ runs: [] });
    const html = await renderOverview();

    expect(html).toContain("No hay ejecuciones registradas para esta fuente.");
    expect(html).not.toContain("no se pudo leer");
  });

  it("shows the runs of a readable history", async () => {
    readRunsSnapshot.mockResolvedValue({ runs: [run] });
    const html = await renderOverview();

    expect(html).toContain("Exitosa");
    expect(html).toContain("Sin problemas en la última ingesta.");
  });

  it.each([
    [[], false],
    [[VIEW_PERMISSIONS.monitoring], true],
  ])("shows the error detail only with monitoring:view (%s)", async (permissions, visible) => {
    requireView.mockResolvedValue({ permissions });
    readRunsSnapshot.mockResolvedValue({
      runs: [{ ...run, stats: { fetchErrors: 1, failedRoutes: [{ code: "101", status: "fetch_error", detail: "secret_detail" }] } }],
    });
    const html = await renderOverview();

    expect(html).toContain("Parcial");
    expect(html).toContain("101");
    expect(html.includes("secret_detail")).toBe(visible);
  });

  it("does not turn authorization failures into an unknown history", async () => {
    const denied = new Error("denied");
    requireView.mockRejectedValue(denied);

    await expect(renderOverview()).rejects.toBe(denied);
    expect(requireView).toHaveBeenCalledWith(VIEW_PERMISSIONS.sources);
    expect(readRunsSnapshot).not.toHaveBeenCalled();
  });
});
