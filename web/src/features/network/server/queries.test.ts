import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ServingStop } from "@/server/serving";

import { listStopsForAnalysis } from "./queries";

const { readNetworkRoutes, readNetworkStops } = vi.hoisted(() => ({
  readNetworkRoutes: vi.fn(),
  readNetworkStops: vi.fn(),
}));

vi.mock("@/server/auth/session", () => ({ requireView: async () => ({}) }));
vi.mock("@/server/serving", () => ({ readNetworkRoutes, readNetworkStops }));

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
