import { beforeEach, describe, expect, it, vi } from "vitest";

import { getNetworkComparison, getNetworkFilterOptions, getNetworkOverview, getNetworkPublicationMeta, getStopPage, listOperatorsForAnalysis } from "@/features/network/server/queries";
import { listRecentRuns } from "@/features/pipelines/server/queries";
import { VIEW_PERMISSIONS } from "@/server/auth/permissions";

import { LIMITS } from "../limits";
import { TOOLS } from "./tools";

vi.mock("@/features/network/server/queries", () => ({
  getNetworkComparison: vi.fn(),
  getNetworkFilterOptions: vi.fn(),
  getNetworkOverview: vi.fn(),
  getNetworkPublicationMeta: vi.fn(),
  getRouteDetail: vi.fn(),
  getStopPage: vi.fn(),
  listOperatorsForAnalysis: vi.fn(),
}));
vi.mock("@/features/pipelines/server/queries", () => ({ listRecentRuns: vi.fn() }));
vi.mock("@/features/quality/server/queries", () => ({ getLatestQuality: vi.fn() }));

const tool = (name: string) => TOOLS.find((candidate) => candidate.name === name)!;
const publishedAt = new Date("2026-12-13T12:00:00Z");
const long = "Destino de nombre bastante largo";
/** Three results of one question share the limit; each must leave room for others. */
const fits = (result: unknown) => expect(JSON.stringify(result).length).toBeLessThan(LIMITS.toolResultChars * 0.75);

beforeEach(() => vi.resetAllMocks());

describe("detalle_paradero", () => {
  const stop = (routes: number) => ({
    code: "PA10", name: "Plaza de Maipú", comuna: "Maipú", axis: "Pajaritos", lon: -70.757, lat: -33.51,
    routes: Array.from({ length: routes }, (_, i) => ({
      code: `${100 + i}`, color: "#000", operator: "Metbus",
      destinations: [{ direction: "ida", destination: long }, { direction: "regreso", destination: long }],
    })),
  });

  it("keeps operators and destinations for those who may open routes", async () => {
    vi.mocked(getStopPage).mockResolvedValue(stop(2));
    const full = await tool("detalle_paradero").run({ codigo: "PA10" }, [VIEW_PERMISSIONS.routes]);
    expect(full).toMatchObject({ cantidadDeRecorridos: 2, recorridos: [{ recorrido: "100", operador: "Metbus" }, { recorrido: "101" }] });
    const basic = await tool("detalle_paradero").run({ codigo: "PA10" }, [VIEW_PERMISSIONS.network]);
    expect(basic).toMatchObject({ recorridos: ["100", "101"] });
    expect(JSON.stringify(basic)).not.toMatch(/Metbus|Destino|-70\.757/);
  });

  it("stays within the limit at a very busy stop", async () => {
    vi.mocked(getStopPage).mockResolvedValue(stop(60));
    const result = await tool("detalle_paradero").run({ codigo: "PA10" }, [VIEW_PERMISSIONS.routes]);
    expect(result).toMatchObject({ cantidadDeRecorridos: 60 });
    fits(result);
  });

  it("reads the code in capitals and says when there is no such stop", async () => {
    expect(tool("detalle_paradero").input.parse({ codigo: "pa10" })).toEqual({ codigo: "PA10" });
    vi.mocked(getStopPage).mockResolvedValue(null);
    expect(await tool("detalle_paradero").run({ codigo: "PA10" }, [])).toEqual({ encontrado: false });
  });
});

it("gives the operator figures in the page's units", async () => {
  vi.mocked(listOperatorsForAnalysis).mockResolvedValue([{ name: "Metbus", color: "#000", routes: 98, meters: 4_120_501 }]);
  vi.mocked(getNetworkPublicationMeta).mockResolvedValue({ publishedAt, isStale: false } as never);
  expect(await tool("cifras_por_operador").run({}, [])).toEqual({
    publicado: "2026-12-13", desactualizado: false, cantidadDeOperadores: 1,
    operadores: [{ nombre: "Metbus", recorridos: 98, km: 4121 }],
  });
  expect(getNetworkPublicationMeta).toHaveBeenCalledWith(VIEW_PERMISSIONS.networkOperators);
});

describe("filtros por comuna y operador", () => {
  beforeEach(() => {
    vi.mocked(getNetworkFilterOptions).mockResolvedValue({ comunas: ["Maipú"], operators: ["Metbus"] });
    vi.mocked(getNetworkPublicationMeta).mockResolvedValue({ publishedAt, isStale: false } as never);
    vi.mocked(listOperatorsForAnalysis).mockResolvedValue([{ name: "Metbus", color: "#000", routes: 7, meters: 90_000 }]);
  });

  it("reads and links the page with the published name", async () => {
    const operators = tool("cifras_por_operador");
    const input = operators.input.parse({ comuna: "maipu", operador: "" });
    const result = await operators.run(input, []);
    expect(listOperatorsForAnalysis).toHaveBeenCalledWith({ comuna: "Maipú", operator: null });
    expect(result).toMatchObject({ filtro: { comuna: "Maipú", operador: null }, operadores: [{ km: 90 }] });
    expect(operators.source(input, result)).toEqual({
      label: "Empresas (recorridos que pasan por Maipú, con sus km completos)",
      href: "/network/operators?comuna=Maip%C3%BA",
    });
  });

  it.each(["resumen_red", "cifras_por_operador"])("never answers with the whole network for an unknown name: %s", async (name) => {
    const result = await tool(name).run({ comuna: "Narnia" }, []);
    expect(result).toEqual({ encontrado: false, comunasDisponibles: ["Maipú"] });
    expect(listOperatorsForAnalysis).not.toHaveBeenCalled();
    expect(getNetworkOverview).not.toHaveBeenCalled();
    expect(tool(name).source({ comuna: "Narnia" }, result).href).not.toContain("?");
  });
});

describe("comparar", () => {
  const comparison = {
    publishedAt, isStale: false, availableOperators: ["Metbus", "Subus"], availableComunas: ["Maipú", "Recoleta"],
    rows: [{ id: "stops", label: "Paraderos", definition: "d", valueA: 912, valueB: 40, formattedA: "912", formattedB: "40", delta: "+872" }],
    sharedRoutes: Array.from({ length: 80 }, (_, i) => ({ code: `${100 + i}`, operator: "Metbus", color: null })),
  };

  it("finds the names however typed and links to that comparison", async () => {
    vi.mocked(getNetworkComparison).mockResolvedValue(comparison as never);
    const input = { tipo: "comunas", a: "maipu", b: "RECOLETA" };
    const result = await tool("comparar").run(input, []);
    expect(getNetworkComparison).toHaveBeenLastCalledWith({ mode: "comunas", a: "Maipú", b: "Recoleta" });
    expect(result).toMatchObject({
      a: "Maipú", b: "Recoleta", cantidadDeRecorridosCompartidos: 80,
      metricas: [{ metrica: "Paraderos", a: "912", b: "40", diferenciaAMenosB: "+872" }],
    });
    expect(tool("comparar").source(input, result).href).toBe("/network/compare?mode=comunas&a=Maip%C3%BA&b=Recoleta");
    fits(result);
  });

  it("never compares other entries than the ones asked for", async () => {
    vi.mocked(getNetworkComparison).mockResolvedValue(comparison as never);
    for (const [a, b] of [["Metbus", "Otro"], ["Metbus", "metbus"]]) {
      const result = await tool("comparar").run({ tipo: "operadores", a, b }, []);
      expect(result).toEqual({ encontrado: false, disponibles: ["Metbus", "Subus"] });
      expect(tool("comparar").source({ tipo: "operadores", a, b }, result).href).toBe("/network/compare");
    }
  });
});

describe("cargas", () => {
  const run = (failed: number) => ({
    id: "1", pipeline: "p", pipelineName: "p", status: "failed", trigger: "schedule", scope: "full" as const,
    startedAt: publishedAt, finishedAt: publishedAt, error: "e".repeat(2000),
    stats: {
      fetchErrors: failed, contractErrors: 0,
      failedRoutes: Array.from({ length: failed }, (_, i) => ({ code: `${100 + i}`, status: "fetch_error", detail: "d".repeat(900) })),
    },
  });

  it("reads the errors through the monitoring permission and bounds them", async () => {
    vi.mocked(listRecentRuns).mockResolvedValue([run(400)]);
    const result = await tool("errores_ultima_carga").run({}, []);
    expect(listRecentRuns).toHaveBeenCalledWith(1, VIEW_PERMISSIONS.monitoring);
    expect(result).toMatchObject({ estado: "failed", recorridosConProblemas: 400 });
    fits(result);
  });

  it("never includes diagnostic text in the summary of runs", async () => {
    vi.mocked(listRecentRuns).mockResolvedValue(Array.from({ length: 5 }, () => run(400)));
    const result = await tool("ultimas_cargas").run({}, []);
    expect(listRecentRuns).toHaveBeenCalledWith(5);
    expect(JSON.stringify(result)).not.toMatch(/ddd|eee/);
    fits(result);
  });
});
