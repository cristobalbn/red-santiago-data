import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ServingRoute, ServingSchedule, ServingStop } from "@/server/serving";

import { NetworkOverview } from "./network-overview";
import { NetworkTrends } from "./network-trends";

const session = vi.hoisted(() => ({ requireView: vi.fn(), can: vi.fn() }));
const { readNetworkMeta, readNetworkRoutesDocument, readNetworkStopsDocument, readNetworkSchedulesDocument, readNetworkChangesDocument } = vi.hoisted(() => ({
  readNetworkMeta: vi.fn(),
  readNetworkRoutesDocument: vi.fn(),
  readNetworkStopsDocument: vi.fn(),
  readNetworkSchedulesDocument: vi.fn(),
  readNetworkChangesDocument: vi.fn(),
}));

vi.mock("@/server/auth/session", () => session);
vi.mock("@/server/serving", () => ({
  readNetworkMeta,
  readNetworkRoutesDocument,
  readNetworkStopsDocument,
  readNetworkSchedulesDocument,
  readNetworkChangesDocument,
}));
vi.mock("./network-map", () => ({ NetworkMap: () => "Mapa de la publicación" }));
vi.mock("./network-charts", () => ({
  ComunaChart: () => null,
  LengthHistogram: () => null,
  OperatorChart: () => null,
  ServiceHoursChart: ({ byHour }: { byHour: Record<string, number[]> }) => `Horarios: ${Object.keys(byHour).join(", ")}`,
}));

const builtAt = "2026-12-07T07:30:00+00:00";
const earlier = "2026-12-06T07:30:00+00:00";
const route: ServingRoute = {
  code: "101", operator: "Operador de prueba", color: null, stops: 2, meters: 1000,
  destinations: [{ direction: "ida", destination: "Terminal", meters: 1000 }],
  comunas: ["Santiago"], validFrom: null, firstSeen: null, versionCount: 1,
};
const stop: ServingStop = {
  code: "PA10", name: "Paradero de prueba", comuna: "Santiago", axis: null,
  lon: -70.65, lat: -33.45, routes: ["101"],
};
const schedule: ServingSchedule = {
  routeCode: "101", direction: "ida", dayType: "saturday", dayTypeRaw: "Sábado", start: "06:00", end: "23:30",
};

async function renderOverview() {
  return renderToStaticMarkup(await NetworkOverview());
}

describe("network publication provenance", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    session.can.mockResolvedValue(true);
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-07T09:00:00Z"));
    readNetworkMeta.mockResolvedValue({ builtAt });
    readNetworkRoutesDocument.mockResolvedValue({ builtAt, routes: [route] });
    readNetworkStopsDocument.mockResolvedValue({ builtAt, stops: [stop] });
    readNetworkSchedulesDocument.mockResolvedValue({ builtAt, schedules: [schedule] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("attributes the figures to the confirmed publication and shows only available day types", async () => {
    const html = await renderOverview();
    expect(html.includes("Datos de red.cl")).toBe(true);
    expect(html.includes('dateTime="2026-12-07T07:30:00.000Z"')).toBe(true);
    expect(html.includes("Publicación desactualizada")).toBe(false);
    expect(html.includes("Mapa de la publicación")).toBe(true);
    expect(html.includes("Horarios: saturday")).toBe(true);
    expect(html.includes("weekday")).toBe(false);
  });

  it("keeps older published figures visible, with a stale publication label", async () => {
    vi.setSystemTime(new Date("2026-12-09T07:30:01Z"));
    const html = await renderOverview();
    expect(html.includes("Publicación desactualizada")).toBe(true);
    expect(html.includes('dateTime="2026-12-07T07:30:00.000Z"')).toBe(true);
    expect(html.includes("Recorridos listados")).toBe(true);
  });

  it("withholds the figures when the routes do not match the completed publication", async () => {
    readNetworkRoutesDocument.mockResolvedValue({ builtAt: earlier, routes: [route] });
    const html = await renderOverview();
    expect(html.includes("Datos de la red no disponibles")).toBe(true);
    expect(html.includes("Recorridos listados")).toBe(false);
    expect(html.includes("<time")).toBe(false);
  });

  it("keeps confirmed routes while withholding unavailable stops and schedules", async () => {
    readNetworkStopsDocument.mockResolvedValue({ builtAt: earlier, stops: [stop] });
    readNetworkSchedulesDocument.mockRejectedValue(new Error("fixture unavailable"));
    const html = await renderOverview();
    expect(html.includes("Recorridos listados")).toBe(true);
    expect(html.includes("Paraderos no disponibles para esta publicación.")).toBe(true);
    expect(html.includes("Horarios no disponibles para esta publicación.")).toBe(true);
    expect(html.includes("Mapa de la publicación")).toBe(false);
    expect(html.includes("Horarios:")).toBe(false);
  });

  it("rejects a date-only or missing publication marker", async () => {
    readNetworkMeta.mockResolvedValueOnce({ builtAt: "2026-12-07" }).mockResolvedValueOnce(null);
    for (let attempt = 0; attempt < 2; attempt++) {
      const html = await renderOverview();
      expect(html.includes("Datos de la red no disponibles")).toBe(true);
      expect(html.includes("<time")).toBe(false);
    }
  });

  it("shows indicator definitions, export link and an honest empty state when filters match no routes", async () => {
    const html = await renderOverview();
    expect(html.includes("Definiciones de indicadores y alcance")).toBe(true);
    expect(html.includes("/api/network/export?dataset=overview")).toBe(true);

    const emptyHtml = renderToStaticMarkup(await NetworkOverview({ filters: { operator: "Inexistente", comuna: null } }));
    expect(emptyHtml.includes("Ningún recorrido coincide con los filtros")).toBe(true);
    expect(emptyHtml.includes("Mapa de la publicación")).toBe(false);
  });

  it("distinguishes an unavailable history from a confirmed publication with no changes", async () => {
    readNetworkChangesDocument
      .mockResolvedValueOnce({ builtAt: earlier, changes: [{ date: "2026-12-06", type: "new" }] })
      .mockRejectedValueOnce(new Error("fixture unavailable"))
      .mockResolvedValueOnce({ builtAt, changes: [] });

    expect(renderToStaticMarkup(await NetworkTrends())).toContain("Historial no disponible");
    expect(renderToStaticMarkup(await NetworkTrends())).toContain("Historial no disponible");
    expect(renderToStaticMarkup(await NetworkTrends())).toContain("aún no registra versiones");
  });

  const changes = [
    { routeCode: "101", date: "2026-10-02", type: "new" },
    { routeCode: "101", date: "2026-12-05", type: "changed", stops: true, shape: false, schedule: true, operator: false },
    { routeCode: "199", date: "2026-12-04", type: "changed", stops: false, shape: false, schedule: false, operator: false },
  ];
  const retired: ServingRoute = { ...route, code: "199", operator: "Otro", comunas: ["Maipú"], listed: false };

  it("lists which routes changed and what, linking only those allowed to open them", async () => {
    readNetworkRoutesDocument.mockResolvedValue({ builtAt, routes: [route, retired] });
    readNetworkChangesDocument.mockResolvedValue({ builtAt, changes });

    const html = renderToStaticMarkup(await NetworkTrends());
    expect(session.requireView).toHaveBeenCalledWith("network:view");
    expect(html).toContain("Cambió paraderos");
    expect(html).toContain("Cambió horarios");
    expect(html).not.toContain("Cambió trazado");
    expect(html).toContain("Cambio menor");
    expect(html).toContain("Dado de baja");
    expect(html).toContain('href="/routes/101"');
    expect(html).not.toContain("noviembre");

    session.can.mockResolvedValue(false);
    expect(renderToStaticMarkup(await NetworkTrends())).not.toContain("href=");
  });

  it("filters the history by operator and comuna", async () => {
    readNetworkRoutesDocument.mockResolvedValue({ builtAt, routes: [route, retired] });
    readNetworkChangesDocument.mockResolvedValue({ builtAt, changes });

    const byComuna = renderToStaticMarkup(await NetworkTrends({ filters: { operator: null, comuna: "Maipú" } }));
    expect(byComuna).toContain('href="/routes/199"');
    expect(byComuna).not.toContain('href="/routes/101"');
    expect(byComuna).not.toContain("octubre");

    const none = renderToStaticMarkup(await NetworkTrends({ filters: { operator: "Inexistente", comuna: null } }));
    expect(none).toContain("No hay cambios observados para los filtros");
  });

  it("does not guess what changed when an older document lacks the flags", async () => {
    readNetworkChangesDocument.mockResolvedValue({ builtAt, changes: [{ routeCode: "101", date: "2026-12-05", type: "changed" }] });
    const html = renderToStaticMarkup(await NetworkTrends());
    expect(html).toContain("Detalle no disponible");
    expect(html).not.toContain("Cambio menor");
  });

  it("reads nothing without the network permission", async () => {
    session.requireView.mockRejectedValue(new Error("denied"));
    await expect(NetworkTrends()).rejects.toThrow("denied");
    expect(readNetworkChangesDocument).not.toHaveBeenCalled();
  });
});
