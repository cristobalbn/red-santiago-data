import type { ServingLine, ServingRoute, ServingRouteDetail, ServingStop } from "../src/server/serving";

const builtAt = "2026-11-22T07:35:00Z";
const routeStops = [
  { code: "PA10", name: "Plaza de Maipú", comuna: "Maipú", axis: "Pajaritos", lon: -70.757, lat: -33.510, routes: ["101", "102", "103", "104", "105"] },
  { code: "PB20", name: "Parque Recoleta", comuna: "Recoleta", axis: "Recoleta", lon: -70.644, lat: -33.417, routes: ["101"] },
] satisfies ServingStop[];

const stops = [...routeStops, ...Array.from({ length: 12 }, (_, index): ServingStop => ({
  code: `PX${index + 1}`,
  name: `Paradero ${index + 1}`,
  comuna: "Santiago",
  axis: "Alameda",
  lon: -70.665 + index * 0.001,
  lat: -33.446,
  routes: ["102"],
}))];

const routes = routeStops[0].routes.map((code): ServingRoute => ({
  code,
  operator: "Redbus Urbano",
  color: "#df152b",
  stops: code === "101" ? 4 : 1,
  meters: code === "101" ? 18_000 : 4_000,
  destinations: code === "101"
    ? [
      { direction: "ida", destination: "Recoleta", meters: 18_000 },
      { direction: "regreso", destination: "Plaza Centro", meters: 18_000 },
    ]
    : [{ direction: "ida", destination: "Plaza Centro", meters: 4_000 }],
  comunas: code === "101" ? ["Maipú", "Recoleta"] : code === "105" ? ["Santiago"] : ["Maipú"],
  validFrom: builtAt,
  firstSeen: builtAt,
  versionCount: 1,
}));

// Retired: red.cl stopped publishing it. Only the finder and the detail pages still show it.
const retired: ServingRoute = {
  ...routes[1], code: "199", operator: "Operador Antiguo", comunas: ["Maipú"], listed: false,
};
for (const stop of routeStops) stop.routes.push(retired.code);
const published = [...routes, retired];

const directions = routes[0].destinations.map((destination, index) => {
  const ordered = index === 0 ? routeStops : routeStops.toReversed();
  return {
    ...destination,
    path: ordered.map(({ lon, lat }): [number, number] => [lon, lat]),
    stops: ordered.map(({ code, name, comuna, axis, lon, lat }, i) => ({
      sequence: i + 1, code, name, comuna, axis, lon, lat,
    })),
    stopCount: ordered.length,
    isItinerary: false,
  };
});
const detail: ServingRouteDetail = { ...routes[0], directions, schedules: [], changes: [] };
const lines: ServingLine[] = directions.map(({ direction, path }) => ({
  code: detail.code, direction, color: detail.color, path,
}));

export const servingFiles = new Map<string, unknown>([
  ["serving/network/meta.json", { builtAt, builtFromRun: "daily-fixture", routes: routes.length, stops: stops.length, meters: 36_000 }],
  ["serving/network/routes.json", { builtAt, routes: published }],
  ["serving/network/changes.json", { builtAt, changes: [
    { routeCode: "101", date: "2026-09-15", type: "new" },
    { routeCode: "101", date: "2026-11-04", type: "changed", stops: true, shape: true, schedule: false, operator: false },
    { routeCode: "101", date: "2026-11-05", type: "changed", stops: false, shape: false, schedule: true, operator: false },
  ] }],
  ["serving/network/stops.json", { builtAt, stops }],
  ["serving/network/schedules.json", { builtAt, schedules: [
    { routeCode: "101", direction: "ida", dayType: "saturday", dayTypeRaw: "Sábado", start: "06:00", end: "23:30" },
  ] }],
  ["serving/network/route/101.json", detail],
  ["serving/network/route/199.json", { ...retired, directions: [], schedules: [], changes: [] } satisfies ServingRouteDetail],
  ["serving/network/lines.json", { builtAt, lines }],
  ["serving/runs.json", { generatedAt: builtAt, lastBuild: { id: "daily-fixture", source: "sweep", builtAt }, runs: [{
    id: "daily-fixture",
    pipeline: "redcl_daily_sweep",
    status: "succeeded",
    trigger: "schedule",
    startedAt: "2026-11-22T07:00:00Z",
    finishedAt: "2026-11-22T07:21:00Z",
    stats: { routesListed: 5, routesEnqueued: 5, routesProcessed: 5, new: 1, changed: 1, unchanged: 3, contractErrors: 0, fetchErrors: 0 },
    error: null,
  }] }],
]);
