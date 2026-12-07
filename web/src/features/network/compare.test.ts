import { describe, expect, it } from "vitest";

import type { ServingRoute, ServingSchedule, ServingStop } from "@/server/serving";

import {
  buildComunaComparisonRows,
  buildComunaProfile,
  buildOperatorComparisonRows,
  buildOperatorProfile,
  sharedRoutesBetweenComunas,
} from "./compare";

const routes: ServingRoute[] = [
  {
    code: "101",
    operator: "Redbus Urbano",
    color: "#df152b",
    stops: 4,
    meters: 18_000,
    destinations: [
      { direction: "ida", destination: "Recoleta", meters: 18_000 },
      { direction: "regreso", destination: "Maipú", meters: 18_000 },
    ],
    comunas: ["Maipú", "Recoleta"],
    validFrom: null,
    firstSeen: null,
    versionCount: 1,
  },
  {
    code: "201",
    operator: "Metbus",
    color: "#0077c8",
    stops: 2,
    meters: 10_000,
    destinations: [{ direction: "ida", destination: "Centro", meters: 10_000 }],
    comunas: ["Maipú", "Santiago"],
    validFrom: null,
    firstSeen: null,
    versionCount: 1,
  },
];

const stops: ServingStop[] = [
  { code: "PA10", name: "Plaza de Maipú", comuna: "Maipú", axis: null, lon: -70.75, lat: -33.51, routes: ["101", "201"] },
  { code: "PB20", name: "Parque Recoleta", comuna: "Recoleta", axis: null, lon: -70.64, lat: -33.41, routes: ["101"] },
];

const schedules: ServingSchedule[] = [
  { routeCode: "101", direction: "ida", dayType: "weekday", dayTypeRaw: "Laboral", start: "06:00", end: "22:00" },
];

describe("network comparisons", () => {
  it("computes real operator profiles and leaves unavailable metrics null instead of zero", () => {
    const a = buildOperatorProfile("Redbus Urbano", routes, stops, schedules);
    const b = buildOperatorProfile("Metbus", routes, null, null);

    expect(a.listedRoutes).toBe(1);
    expect(a.directions).toBe(2);
    expect(a.meters).toBe(36_000);
    expect(a.stops).toBe(2);
    expect(a.scheduledRoutes).toBe(1);
    expect(a.avgServiceHours).toBe(16);

    expect(b.stops).toBeNull();
    expect(b.scheduledRoutes).toBeNull();
    expect(b.avgServiceHours).toBeNull();

    const rows = buildOperatorComparisonRows(a, b);
    const stopsRow = rows.find((r) => r.id === "stops");
    expect(stopsRow?.formattedA).toBe("2");
    expect(stopsRow?.formattedB).toBe("—");
    expect(stopsRow?.delta).toBe("—");
  });

  it("computes comuna profiles and shared routes honestly", () => {
    const maipu = buildComunaProfile("Maipú", routes, stops, schedules);
    const recoleta = buildComunaProfile("Recoleta", routes, stops, schedules);

    expect(maipu.listedRoutes).toBe(2);
    expect(maipu.operators).toBe(2);
    expect(maipu.stops).toBe(1);
    expect(maipu.avgRoutesPerStop).toBe(2);
    expect(recoleta.listedRoutes).toBe(1);
    expect(recoleta.operators).toBe(1);

    const shared = sharedRoutesBetweenComunas(routes, "Maipú", "Recoleta");
    expect(shared.map((r) => r.code)).toEqual(["101"]);

    const rows = buildComunaComparisonRows(maipu, recoleta);
    expect(rows.find((r) => r.id === "listedRoutes")?.delta).toBe("+1");
  });
});
