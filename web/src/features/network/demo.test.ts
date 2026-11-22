import { describe, expect, it } from "vitest";

import { demandProfile, operatorMetrics, routeMetrics, routeZone, seeded, stopMetrics, weeklyBoardings } from "./demo";

describe("simulated data", () => {
  it("is deterministic for the same seed", () => {
    const a = seeded("x");
    const b = seeded("x");
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    expect(seeded("y")()).not.toBe(seeded("x")());
  });

  it("keeps generated metrics in plausible ranges", () => {
    const [route] = routeMetrics([{ code: "101", operator: "X", color: null, meters: 25_000, stops: 76 }]);
    expect(route.speedKmh).toBeGreaterThanOrEqual(13);
    expect(route.speedKmh).toBeLessThanOrEqual(28);
    expect(route.occupancy).toBeLessThanOrEqual(98);
    expect(route.travelMinutes).toBe(Math.round((25 / route.speedKmh) * 60));

    const [stop] = stopMetrics([{ code: "PA1", name: "Parada 1 - Metro Baquedano", comuna: "Santiago", routes: 10 }]);
    expect(stop.kind).toBe("Intermodal");
    expect(stop.boardings).toBeGreaterThan(0);

    const [operator] = operatorMetrics([{ name: "Op", color: null, routes: 20, meters: 1 }]);
    expect(operator.monthly).toHaveLength(12);
    expect(operator.punctuality).toBeLessThanOrEqual(99);
  });

  it("peaks at commute hours on weekdays", () => {
    expect(demandProfile(7.6, false)).toBeGreaterThan(demandProfile(3, false));
    expect(demandProfile(18.6, false)).toBeGreaterThan(demandProfile(15.5, false));
    expect(weeklyBoardings().values).toHaveLength(7 * 19);
  });

  it("classifies routes by code", () => {
    expect(routeZone("101")).toBe("Troncal");
    expect(routeZone("d18")).toBe("Zona D");
  });
});
