import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ServingStop } from "@/server/serving";

import {
  getNetworkComparison,
  getNetworkFilterOptions,
  getNetworkOverview,
  listNetworkRoutes,
  listOperatorsForAnalysis,
  listScheduleWindows,
  listStopsForAnalysis,
} from "./queries";

const serving = vi.hoisted(() => ({
  readNetworkRoutes: vi.fn(),
  readNetworkStops: vi.fn(),
  readNetworkSchedules: vi.fn(),
  readNetworkMeta: vi.fn(),
  readNetworkRoutesDocument: vi.fn(),
  readNetworkStopsDocument: vi.fn(),
  readNetworkSchedulesDocument: vi.fn(),
}));
const { readNetworkRoutes, readNetworkStops } = serving;

vi.mock("@/server/auth/session", () => ({ requireView: async () => ({}) }));
vi.mock("@/server/serving", () => serving);

const stop = (code: string, name: string, routes: string[], comuna = "Santiago"): ServingStop => ({
  code, name, comuna, axis: null, lon: -70.65, lat: -33.45, routes,
});

describe("stops analysis", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    readNetworkRoutes.mockResolvedValue([{ code: "101", operator: "Metbus", comunas: ["Santiago"] }]);
    readNetworkStops.mockResolvedValue([
      ...Array.from({ length: 700 }, (_, i) => stop(`PX${i}`, `Paradero ${i}`, ["101", "102"])),
      stop("PZ1", "Plaza Ñuñoa", ["101"]),
    ]);
  });

  it("sends the 600 busiest stops and says how many there are", async () => {
    const result = await listStopsForAnalysis();
    expect(result).toMatchObject({ total: 701, matched: 701 });
    expect(result.stops).toHaveLength(600);
    expect(result.stops.map(({ code }) => code)).not.toContain("PZ1");
  });

  it("searches every stop, not only the ones sent", async () => {
    const result = await listStopsForAnalysis(undefined, "plaza nunoa");
    expect(result).toMatchObject({ total: 701, matched: 1 });
    expect(result.stops).toEqual([{ code: "PZ1", name: "Plaza Ñuñoa", comuna: "Santiago", routes: 1 }]);
  });

  it("searches within the operator and comuna filters", async () => {
    const result = await listStopsForAnalysis({ operator: "Metbus", comuna: "Maipú" }, "plaza");
    expect(result).toEqual({ total: 0, matched: 0, stops: [] });
  });
});

describe("retired routes", () => {
  const route = (code: string, operator: string, comuna: string, listed?: boolean) => ({
    code, operator, color: null, stops: 1, meters: 1000, comunas: [comuna], listed,
    destinations: [{ direction: "ida", destination: "Terminal", meters: 1000 }],
  });
  const routes = [route("101", "Metbus", "Santiago"), route("199", "Antiguo", "Maipú", false)];
  const stops = [stop("PA1", "Alameda", ["101", "199"])];
  const schedules = routes.map(({ code }) => ({
    routeCode: code, direction: "ida", dayType: "saturday", dayTypeRaw: null, start: "06:00", end: "23:00",
  }));
  const builtAt = "2026-11-22T07:35:00Z";

  beforeEach(() => {
    vi.resetAllMocks();
    serving.readNetworkRoutes.mockResolvedValue(routes);
    serving.readNetworkStops.mockResolvedValue(stops);
    serving.readNetworkSchedules.mockResolvedValue(schedules);
    serving.readNetworkMeta.mockResolvedValue({ builtAt });
    serving.readNetworkRoutesDocument.mockResolvedValue({ builtAt, routes });
    serving.readNetworkStopsDocument.mockResolvedValue({ builtAt, stops });
    serving.readNetworkSchedulesDocument.mockResolvedValue({ builtAt, schedules });
  });

  it("are left out of every figure", async () => {
    expect((await listOperatorsForAnalysis()).map(({ name }) => name)).toEqual(["Metbus"]);
    expect((await listStopsForAnalysis()).stops).toMatchObject([{ code: "PA1", routes: 1 }]);
    expect((await listScheduleWindows()).map(({ routeCode }) => routeCode)).toEqual(["101"]);
    expect(await getNetworkFilterOptions()).toEqual({ operators: ["Metbus"], comunas: ["Santiago"] });

    const overview = await getNetworkOverview();
    expect(overview?.totals).toMatchObject({ routes: 1, retired: 1, operators: 1, meters: 1000 });
    expect(overview?.topStops).toMatchObject([{ routes: 1 }]);

    const comparison = await getNetworkComparison({ mode: "operators" });
    expect(comparison?.availableOperators).toEqual(["Metbus"]);
    expect(comparison?.operatorA).toMatchObject({ listedRoutes: 1, directions: 1, meters: 1000 });
  });

  it("stay in the route list the finder reads", async () => {
    expect((await listNetworkRoutes()).map(({ code, listed }) => [code, listed])).toEqual([["101", true], ["199", false]]);
  });
});
