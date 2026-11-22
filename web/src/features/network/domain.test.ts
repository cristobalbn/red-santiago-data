import { describe, expect, it } from "vitest";

import {
  comunaRuns,
  formatComuna,
  cumulativeDistances,
  haversineMeters,
  histogram,
  normalizeColor,
  parsePath,
  pathLengthMeters,
  pointAlong,
  stopOffsets,
  routesInServiceByHour,
  serviceWindow,
  toMinutes,
} from "./domain";

describe("paths", () => {
  it("parses lon/lat pairs and drops broken points", () => {
    expect(parsePath("-70.6 -33.4;bad;-70.5 -33.5")).toEqual([
      [-70.6, -33.4],
      [-70.5, -33.5],
    ]);
    expect(parsePath(null)).toEqual([]);
  });

  it("measures distances on the sphere", () => {
    // One degree of latitude is ~111.2 km.
    expect(haversineMeters([-70, -33], [-70, -34])).toBeCloseTo(111_195, -2);
    expect(pathLengthMeters([[-70, -33], [-70, -33.5], [-70, -34]])).toBeCloseTo(111_195, -2);
  });

  it("interpolates a point along the path", () => {
    const path: [number, number][] = [[0, 0], [0, 1], [0, 2]];
    const cumulative = cumulativeDistances(path);
    const [lon, lat] = pointAlong(path, cumulative, cumulative[2] * 0.75);
    expect(lon).toBe(0);
    expect(lat).toBeCloseTo(1.5, 5);
    expect(pointAlong(path, cumulative, -5)).toEqual([0, 0]);
    expect(pointAlong(path, cumulative, 1e12)).toEqual([0, 2]);
  });
});

describe("stopOffsets", () => {
  it("places stops along the shape in order, even on a loop", () => {
    // Out and back along the same street: the return stop must not snap to the outbound leg.
    const path: [number, number][] = [[0, 0], [0, 0.01], [0, 0.02], [0, 0.01], [0, 0]];
    const cumulative = cumulativeDistances(path);
    const offsets = stopOffsets(path, cumulative, [[0, 0], [0, 0.02], [0, 0.0101], null]);
    expect(offsets[0]).toBe(0);
    expect(offsets[1]).toBe(cumulative[2]);
    expect(offsets[2]).toBe(cumulative[3]);
    expect(offsets[3]).toBeNull();
  });
});

describe("schedules", () => {
  it("reads HH:MM", () => {
    expect(toMinutes("05:30")).toBe(330);
    expect(toMinutes("x")).toBeNull();
  });

  it("wraps windows that end after midnight", () => {
    expect(serviceWindow("22:00", "01:30")).toEqual([1320, 1530]);
    expect(serviceWindow(null, "01:00")).toBeNull();
  });

  it("counts distinct routes in service per hour", () => {
    const hours = routesInServiceByHour(
      [
        { routeCode: "101", dayType: "weekday", startTime: "05:30", endTime: "07:00" },
        { routeCode: "101", dayType: "weekday", startTime: "06:00", endTime: "06:30" },
        { routeCode: "N1", dayType: "weekday", startTime: "23:30", endTime: "00:30" },
        { routeCode: "200", dayType: "saturday", startTime: "06:00", endTime: "07:00" },
      ],
      "weekday",
    );
    expect(hours[5]).toBe(1);
    expect(hours[6]).toBe(1);
    expect(hours[7]).toBe(0);
    expect(hours[23]).toBe(1);
    expect(hours[0]).toBe(1);
  });
});

describe("aggregations", () => {
  it("bins values and clamps the tail", () => {
    expect(histogram([1, 4, 6, 99], 5, 3)).toEqual([
      { from: 0, count: 2 },
      { from: 5, count: 1 },
      { from: 10, count: 1 },
    ]);
  });

  it("collapses consecutive comunas", () => {
    expect(comunaRuns(["A", "A", "B", null, "A"])).toEqual([
      { comuna: "A", count: 2 },
      { comuna: "B", count: 1 },
      { comuna: "Sin comuna", count: 1 },
      { comuna: "A", count: 1 },
    ]);
  });

  it("title-cases comunas", () => {
    expect(formatComuna("PEDRO AGUIRRE CERDA")).toBe("Pedro Aguirre Cerda");
    expect(formatComuna("ÑUÑOA")).toBe("Ñuñoa");
    expect(formatComuna("SAN JOSÉ DE MAIPO")).toBe("San José de Maipo");
    expect(formatComuna(" ")).toBeNull();
  });

  it("normalizes operator colors", () => {
    expect(normalizeColor("#00A77F")).toBe("#00a77f");
    expect(normalizeColor("00a77f")).toBe("#00a77f");
    expect(normalizeColor("verde")).toBeNull();
  });
});
