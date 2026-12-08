import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { VIEW_PERMISSIONS } from "@/server/auth/permissions";
import type { ServingRun } from "@/server/serving";

import { OverviewActivity, OverviewDashboard } from "./overview-dashboard";

const { readRunsSnapshot, requireView } = vi.hoisted(() => ({
  readRunsSnapshot: vi.fn(),
  requireView: vi.fn(),
}));

vi.mock("@/server/auth/session", () => ({ requireView }));
vi.mock("@/server/serving", () => ({ readRunsSnapshot }));
vi.mock("./overview-activity-chart", () => ({
  OverviewActivityChart: ({ points }: { points: { changes: number | null; errors: number | null }[] }) =>
    points.map(({ changes, errors }) => `Cambios: ${changes}, errores: ${errors}`).join(" / "),
}));

const run: ServingRun = {
  id: "fixture",
  pipeline: "redcl_daily_sweep",
  status: "succeeded",
  trigger: "schedule",
  startedAt: "2026-12-07T07:00:00Z",
  finishedAt: "2026-12-07T07:21:00Z",
  stats: { routesListed: 5, new: 0, changed: 0, fetchErrors: 0, contractErrors: 0 },
  error: null,
};
const publishedAt = "2026-12-07T08:00:00Z";

describe("Overview freshness and coverage", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-07T09:00:00Z"));
    requireView.mockResolvedValue({});
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("labels an old completed run even when the history was published recently", async () => {
    readRunsSnapshot.mockResolvedValue({
      generatedAt: publishedAt,
      runs: [{ ...run, startedAt: "2026-10-01T07:00:00Z", finishedAt: "2026-10-01T07:21:00Z" }],
    });

    const html = renderToStaticMarkup(await OverviewDashboard());
    expect(html.includes("Datos desactualizados")).toBe(true);
    expect(html.includes("2026-10-01T07:21:00.000Z")).toBe(true);
    expect(html.includes("2026-12-07T08:00:00.000Z")).toBe(true);
    expect(html.includes("Sin barridos en los últimos 30 días")).toBe(true);
    expect(html.includes(">0</dd>")).toBe(false);
    expect(html.includes(">5</dd>")).toBe(true);
  });

  it("keeps measured zeros while withholding totals with missing inputs", async () => {
    readRunsSnapshot.mockResolvedValue({
      generatedAt: publishedAt,
      runs: [{ ...run, stats: { ...run.stats, contractErrors: undefined } }],
    });

    const html = renderToStaticMarkup(await OverviewDashboard());
    expect(html.includes("Datos incompletos en los últimos 30 días")).toBe(true);
    expect(html.match(/>0<\/dd>/g)).toHaveLength(1);
    expect(html.includes("Datos desactualizados")).toBe(false);
    expect(renderToStaticMarkup(await OverviewActivity())).toContain("Cambios: 0, errores: null");
  });

  it("does not let a partial run update sweep freshness or coverage", async () => {
    readRunsSnapshot.mockResolvedValue({
      generatedAt: publishedAt,
      runs: [
        { ...run, id: "partial", scope: "partial", stats: { ...run.stats, routesListed: 1 } },
        { ...run, startedAt: "2026-10-01T07:00:00Z", finishedAt: "2026-10-01T07:21:00Z" },
      ],
    });
    const html = renderToStaticMarkup(await OverviewDashboard());
    expect(html).toContain("Datos desactualizados");
    expect(html).toContain("2026-10-01T07:21:00.000Z");
    expect(html).toContain(">5</dd>");
  });

  it("distinguishes a missing publication from a published empty history", async () => {
    readRunsSnapshot.mockResolvedValueOnce(null).mockResolvedValueOnce({ generatedAt: publishedAt, runs: [] });

    const missing = renderToStaticMarkup(await OverviewDashboard());
    expect(missing.includes("Historial de barridos no disponible")).toBe(true);
    expect(missing.includes("Sin ejecuciones todavía")).toBe(false);
    const empty = renderToStaticMarkup(await OverviewDashboard());
    expect(empty.includes("Sin ejecuciones todavía")).toBe(true);
    expect(empty.includes("Historial de barridos no disponible")).toBe(false);
  });

  it("reports a read failure as unavailable while keeping authorization failures intact", async () => {
    const error = new Error("local fixture read failed");
    readRunsSnapshot.mockRejectedValueOnce(error);
    const logError = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const html = renderToStaticMarkup(await OverviewActivity());
      expect(html).toContain("Actividad de barridos no disponible.");
      expect(html).not.toContain(error.message);
    } finally {
      logError.mockRestore();
    }

    requireView.mockRejectedValueOnce(error);
    await expect(OverviewDashboard()).rejects.toBe(error);
    expect(requireView).toHaveBeenCalledWith(VIEW_PERMISSIONS.overview);
    expect(readRunsSnapshot).toHaveBeenCalledTimes(1);
  });
});
