import "server-only";

import { z } from "zod";

import { VIEW_PERMISSIONS } from "@/server/auth/permissions";
import { requireView } from "@/server/auth/session";
import {
  readNetworkMeta,
  readNetworkRoutes,
  readNetworkRoutesDocument,
  readNetworkSchedules,
  readNetworkSchedulesDocument,
  readNetworkStops,
  readNetworkStopsDocument,
  readRouteDetail,
  type ServingRoute,
  type ServingStop,
} from "@/server/serving";

import { DAY_TYPES, type DayType, histogram, type LonLat, routesInServiceByHour, serviceWindow } from "../domain";

/*
 * Network data comes from the serving layer the daily pipeline publishes
 * (serving/network/*.json, decision 017). Aggregations are cheap and done here.
 */

// ------------------------------------------------------------------ overview

export type NetworkOverview = {
  publishedAt: Date;
  isStale: boolean;
  totals: { routes: number; retired: number; stops: number | null; comunas: number | null; operators: number; meters: number; avgStops: number | null };
  operators: { name: string; color: string | null; routes: number; meters: number }[];
  comunas: { comuna: string; stops: number; routes: number }[];
  /** Compact stop list for the map: [lon, lat, routes, code]. */
  stopPoints: [number, number, number, string][] | null;
  topStops: { code: string; name: string | null; comuna: string | null; routes: number }[];
  lengthBins: { from: number; count: number }[];
  longest: { code: string; direction: string; destination: string | null; meters: number; color: string | null }[];
  serviceByHour: Partial<Record<DayType, number[]>>;
};

const publicationDate = z.iso.datetime({ offset: true });
const publicationMaxAgeMs = 48 * 60 * 60 * 1000;

function operatorsOf(routes: ServingRoute[]) {
  const byName = new Map<string, { name: string; color: string | null; routes: number; meters: number }>();
  for (const route of routes) {
    const name = route.operator ?? "Sin operador";
    const entry = byName.get(name) ?? { name, color: null, routes: 0, meters: 0 };
    entry.color ??= route.color;
    entry.routes += 1;
    entry.meters += route.destinations.reduce((total, d) => total + d.meters, 0);
    byName.set(name, entry);
  }
  return [...byName.values()].sort((a, b) => b.routes - a.routes);
}

export async function getNetworkOverview(): Promise<NetworkOverview | null> {
  await requireView(VIEW_PERMISSIONS.network);
  const [metaResult, routesResult, stopsResult, schedulesResult] = await Promise.allSettled([
    readNetworkMeta(),
    readNetworkRoutesDocument(),
    readNetworkStopsDocument(),
    readNetworkSchedulesDocument(),
  ]);
  const value = <T,>(result: PromiseSettledResult<T>) => result.status === "fulfilled" ? result.value : null;
  const parsed = publicationDate.safeParse(value(metaResult)?.builtAt);
  const routesDocument = value(routesResult);
  // The publisher writes meta.json last. A cached file can belong to a different build.
  if (!parsed.success || routesDocument?.builtAt !== parsed.data || !Array.isArray(routesDocument.routes)) return null;
  const publishedAt = new Date(parsed.data);
  const age = Date.now() - publishedAt.getTime();
  if (!Number.isFinite(age) || age < 0) return null;

  const { routes } = routesDocument;
  const stopsDocument = value(stopsResult);
  const schedulesDocument = value(schedulesResult);
  const stops = stopsDocument?.builtAt === parsed.data && Array.isArray(stopsDocument.stops) ? stopsDocument.stops : null;
  const schedules = schedulesDocument?.builtAt === parsed.data && Array.isArray(schedulesDocument.schedules)
    ? schedulesDocument.schedules : [];

  const directions = routes.flatMap((route) =>
    route.destinations.map((d) => ({ ...d, code: route.code, color: route.color })),
  );
  const directionStops = routes.reduce((total, route) => total + route.stops, 0);

  const comunaStops = new Map<string, number>();
  for (const stop of stops ?? []) {
    if (stop.comuna) comunaStops.set(stop.comuna, (comunaStops.get(stop.comuna) ?? 0) + 1);
  }
  const comunaRoutes = new Map<string, number>();
  for (const route of routes) {
    for (const comuna of route.comunas) comunaRoutes.set(comuna, (comunaRoutes.get(comuna) ?? 0) + 1);
  }
  const comunas = [...comunaStops.entries()]
    .map(([comuna, count]) => ({ comuna, stops: count, routes: comunaRoutes.get(comuna) ?? 0 }))
    .sort((a, b) => b.stops - a.stops);

  const operators = operatorsOf(routes);
  const windows = schedules
    .filter(({ start, end }) => serviceWindow(start, end) !== null)
    .map((s) => ({ routeCode: s.routeCode, dayType: s.dayType, startTime: s.start, endTime: s.end }));
  const serviceByHour: NetworkOverview["serviceByHour"] = {};
  for (const { id } of DAY_TYPES) {
    if (windows.some(({ dayType }) => dayType === id)) serviceByHour[id] = routesInServiceByHour(windows, id);
  }

  return {
    publishedAt,
    isStale: age > publicationMaxAgeMs,
    totals: {
      routes: routes.filter((r) => r.listed !== false).length,
      retired: routes.filter((r) => r.listed === false).length,
      stops: stops?.length ?? null,
      comunas: stops ? comunas.length : null,
      operators: operators.length,
      meters: directions.reduce((total, d) => total + d.meters, 0),
      avgStops: directions.length ? directionStops / directions.length : null,
    },
    operators,
    comunas,
    stopPoints: stops?.map((s) => [s.lon, s.lat, s.routes.length, s.code]) ?? null,
    topStops: [...(stops ?? [])]
      .sort((a, b) => b.routes.length - a.routes.length)
      .slice(0, 10)
      .map((s) => ({ code: s.code, name: s.name, comuna: s.comuna, routes: s.routes.length })),
    lengthBins: histogram(
      directions.map((d) => d.meters / 1000),
      4,
      12,
    ),
    longest: [...directions]
      .sort((a, b) => b.meters - a.meters)
      .slice(0, 8)
      .map((d) => ({ code: d.code, direction: d.direction, destination: d.destination, meters: d.meters, color: d.color })),
    serviceByHour,
  };
}

// ------------------------------------------------------------------ route list

export type RouteListItem = {
  code: string;
  operator: string | null;
  color: string | null;
  destinations: { direction: string; destination: string | null }[];
  meters: number;
  stops: number;
  comunas: string[];
  listed: boolean;
};

export async function listNetworkRoutes(
  permission: typeof VIEW_PERMISSIONS.routes | typeof VIEW_PERMISSIONS.network = VIEW_PERMISSIONS.routes,
): Promise<RouteListItem[]> {
  await requireView(permission);
  return (await readNetworkRoutes()).map(({ code, operator, color, destinations, meters, stops, comunas, listed }) => ({
    code,
    operator,
    color,
    destinations: destinations.map(({ direction, destination }) => ({ direction, destination })),
    meters,
    stops,
    comunas,
    listed: listed !== false,
  }));
}

// ------------------------------------------------------------------ route detail

export type RouteStop = {
  sequence: number;
  code: string | null;
  name: string | null;
  comuna: string | null;
  axis: string | null;
  lon: number | null;
  lat: number | null;
  transfers: string[];
};

export type RouteDirection = {
  direction: string;
  destination: string | null;
  meters: number;
  path: LonLat[];
  stops: RouteStop[];
};

export type RouteDetail = {
  code: string;
  operator: string | null;
  color: string | null;
  validFrom: string | null;
  firstSeen: string | null;
  versionCount: number;
  listed: boolean;
  directions: RouteDirection[];
  schedules: { direction: string; dayType: string; dayTypeRaw: string | null; start: string | null; end: string | null }[];
  changes: { date: string; type: string; stops: boolean; shape: boolean; schedule: boolean; operator: boolean }[];
};

export async function getRouteDetail(code: string): Promise<RouteDetail | null> {
  await requireView(VIEW_PERMISSIONS.routes);
  const [route, stops] = await Promise.all([readRouteDetail(code), readNetworkStops()]);
  if (!route) return null;
  const servedBy = new Map(stops.map((s) => [s.code, s.routes]));

  return {
    code: route.code,
    operator: route.operator,
    color: route.color,
    validFrom: route.validFrom,
    firstSeen: route.firstSeen,
    versionCount: route.versionCount,
    listed: route.listed !== false,
    directions: route.directions.map((d) => ({
      direction: d.direction,
      destination: d.destination,
      meters: d.meters,
      path: d.path,
      stops: d.stops.map((s) => ({
        ...s,
        transfers: s.code ? (servedBy.get(s.code) ?? []).filter((other) => other !== route.code) : [],
      })),
    })),
    schedules: route.schedules,
    changes: route.changes,
  };
}

// ------------------------------------------------------------------ stop detail (map popup)

export type StopDetail = {
  code: string;
  name: string | null;
  comuna: string | null;
  axis: string | null;
  routes: { code: string; color: string | null; direction: string; destination: string | null }[];
};

export async function getStopDetail(code: string): Promise<StopDetail | null> {
  await requireView([VIEW_PERMISSIONS.network, VIEW_PERMISSIONS.routes]);
  const [stops, routes] = await Promise.all([readNetworkStops(), readNetworkRoutes()]);
  const stop = stops.find((s) => s.code === code);
  if (!stop) return null;
  const byCode = new Map(routes.map((r) => [r.code, r]));
  return {
    code: stop.code,
    name: stop.name,
    comuna: stop.comuna,
    axis: stop.axis,
    // The serving layer knows which routes serve a stop, not in which direction:
    // list each route's destinations so the popup can say where it goes.
    routes: stop.routes.flatMap((routeCode) => {
      const route = byCode.get(routeCode);
      const destinations = route?.destinations.length ? route.destinations : [{ direction: "ida", destination: null }];
      return destinations.map((d) => ({
        code: routeCode,
        color: route?.color ?? null,
        direction: d.direction,
        destination: d.destination,
      }));
    }),
  };
}

// ------------------------------------------------------------------ inputs for the analysis tabs (real entities)

/** The most served stops, with how many routes pass through each. */
export async function listStopsForAnalysis(limit = 600) {
  await requireView(VIEW_PERMISSIONS.network);
  const served = (s: ServingStop) => s.routes.length;
  return (await readNetworkStops())
    .filter((s) => s.routes.length > 0)
    .sort((a, b) => served(b) - served(a) || a.code.localeCompare(b.code))
    .slice(0, limit)
    .map((s) => ({ code: s.code, name: s.name, comuna: s.comuna, routes: served(s) }));
}

export async function listOperatorsForAnalysis() {
  await requireView(VIEW_PERMISSIONS.network);
  return operatorsOf(await readNetworkRoutes());
}

export async function listScheduleWindows() {
  await requireView(VIEW_PERMISSIONS.network);
  return (await readNetworkSchedules()).map((s) => ({
    routeCode: s.routeCode,
    direction: s.direction,
    dayType: s.dayType,
    startTime: s.start,
    endTime: s.end,
  }));
}

// ------------------------------------------------------------------ stop page

export type StopPage = {
  code: string;
  name: string | null;
  comuna: string | null;
  axis: string | null;
  lon: number;
  lat: number;
  routes: { code: string; color: string | null; operator: string | null; destinations: { direction: string; destination: string | null }[] }[];
};

export async function getStopPage(code: string): Promise<StopPage | null> {
  await requireView([VIEW_PERMISSIONS.network, VIEW_PERMISSIONS.routes]);
  const [stops, routes] = await Promise.all([readNetworkStops(), readNetworkRoutes()]);
  const stop = stops.find((s) => s.code === code);
  if (!stop) return null;
  const byCode = new Map(routes.map((r) => [r.code, r]));
  return {
    ...stop,
    routes: stop.routes.map((routeCode) => {
      const route = byCode.get(routeCode);
      return {
        code: routeCode,
        color: route?.color ?? null,
        operator: route?.operator ?? null,
        destinations: (route?.destinations ?? []).map(({ direction, destination }) => ({ direction, destination })),
      };
    }),
  };
}
