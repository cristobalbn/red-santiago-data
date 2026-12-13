import "server-only";

import { cache } from "react";
import { z } from "zod";

import { NETWORK_PAGES } from "@/config/navigation";
import { VIEW_PERMISSIONS, type ViewPermission } from "@/server/auth/permissions";
import { requireView } from "@/server/auth/session";
import {
  readNetworkChangesDocument,
  readNetworkMeta,
  readNetworkRoutes,
  readNetworkRoutesDocument,
  readNetworkSchedules,
  readNetworkSchedulesDocument,
  readNetworkStops,
  readNetworkStopsDocument,
  readRouteDetail,
  type ServingRoute,
  type ServingSchedule,
  type ServingStop,
} from "@/server/serving";

import {
  buildComunaComparisonRows,
  buildComunaProfile,
  buildOperatorComparisonRows,
  buildOperatorProfile,
  type CompareMode,
  type ComparisonMetricRow,
  type ComunaComparisonProfile,
  type OperatorComparisonProfile,
  sharedRoutesBetweenComunas,
} from "../compare";
import { CHANGE_LABELS, DAY_TYPES, type DayType, histogram, type LonLat, routesInServiceByHour, serviceWindow } from "../domain";
import {
  filterStopsByNetwork,
  hasActiveFilters,
  matchesRouteFilters,
  matchesStopSearch,
  type NetworkFilters,
  normalizeOperator,
  withoutRetiredRoutes,
} from "../filters";

/*
 * Network data comes from the serving layer the daily pipeline publishes
 * (serving/network/*.json, decision 017). Aggregations are cheap and done here.
 */

// ------------------------------------------------------------------ overview

export type NetworkOverview = {
  publishedAt: Date;
  isStale: boolean;
  filters: NetworkFilters;
  scope: {
    totalListedRoutes: number;
    totalStops: number | null;
    totalComunas: number | null;
    hasStopsData: boolean;
    hasSchedulesData: boolean;
  };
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

export type ConfirmedNetworkSnapshot = {
  publishedAt: Date;
  isStale: boolean;
  routes: ServingRoute[];
  stops: ServingStop[] | null;
  schedules: ServingSchedule[] | null;
};

const publicationDate = z.iso.datetime({ offset: true });
const observationDate = z.iso.date();
const publicationMaxAgeMs = 48 * 60 * 60 * 1000;
const EMPTY_FILTERS: NetworkFilters = { operator: null, comuna: null };

export const readConfirmedNetworkSnapshot = cache(async (): Promise<ConfirmedNetworkSnapshot | null> => {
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

  const stopsDocument = value(stopsResult);
  const schedulesDocument = value(schedulesResult);
  const stops = stopsDocument?.builtAt === parsed.data && Array.isArray(stopsDocument.stops) ? stopsDocument.stops : null;
  const schedules = schedulesDocument?.builtAt === parsed.data && Array.isArray(schedulesDocument.schedules)
    ? schedulesDocument.schedules : null;

  return {
    publishedAt,
    isStale: age > publicationMaxAgeMs,
    routes: routesDocument.routes,
    stops,
    schedules,
  };
});

function operatorsOf(routes: ServingRoute[]) {
  const byName = new Map<string, { name: string; color: string | null; routes: number; meters: number }>();
  for (const route of routes) {
    const name = normalizeOperator(route.operator);
    const entry = byName.get(name) ?? { name, color: null, routes: 0, meters: 0 };
    entry.color ??= route.color;
    entry.routes += 1;
    entry.meters += route.destinations.reduce((total, d) => total + d.meters, 0);
    byName.set(name, entry);
  }
  return [...byName.values()].sort((a, b) => b.routes - a.routes);
}

/** The filter bar is shared by every tab of the analysis. */
const NETWORK_VIEWS = NETWORK_PAGES.map(({ permission }) => permission);

export async function getNetworkFilterOptions(): Promise<{ operators: string[]; comunas: string[] }> {
  await requireView(NETWORK_VIEWS);
  const snapshot = await readConfirmedNetworkSnapshot();
  if (!snapshot) return { operators: [], comunas: [] };
  const { routes } = withoutRetiredRoutes(snapshot);
  const operators = [...new Set(routes.map((r) => normalizeOperator(r.operator)))].sort((a, b) => a.localeCompare(b, "es"));
  const comunaSet = new Set<string>();
  for (const route of routes) {
    for (const c of route.comunas) comunaSet.add(c);
  }
  for (const stop of snapshot.stops ?? []) {
    if (stop.comuna) comunaSet.add(stop.comuna);
  }
  const comunas = [...comunaSet].sort((a, b) => a.localeCompare(b, "es"));
  return { operators, comunas };
}

export type PublicationMeta = {
  publishedAt: Date;
  isStale: boolean;
  totalListedRoutes: number;
  totalStops: number | null;
  totalComunas: number | null;
  hasStopsData: boolean;
  hasSchedulesData: boolean;
};

export async function getNetworkPublicationMeta(
  permission: ViewPermission = VIEW_PERMISSIONS.network,
): Promise<PublicationMeta | null> {
  await requireView(permission);
  const snapshot = await readConfirmedNetworkSnapshot();
  if (!snapshot) return null;
  const comunaSet = new Set<string>();
  for (const stop of snapshot.stops ?? []) {
    if (stop.comuna) comunaSet.add(stop.comuna);
  }
  return {
    publishedAt: snapshot.publishedAt,
    isStale: snapshot.isStale,
    totalListedRoutes: snapshot.routes.filter((r) => r.listed !== false).length,
    totalStops: snapshot.stops?.length ?? null,
    totalComunas: snapshot.stops ? comunaSet.size : null,
    hasStopsData: snapshot.stops !== null,
    hasSchedulesData: snapshot.schedules !== null,
  };
}

export type RouteChange = {
  code: string;
  color: string | null;
  listed: boolean;
  date: string;
  type: "new" | "changed";
  /** What differs from the previous version; null when the document does not say. */
  what: string[] | null;
};

export type ChangeMonth = { month: string; first: number; changed: number; events: RouteChange[] };

/**
 * The published version events by observation month, without filling gaps. Retired
 * routes stay: it is history. Filters match each route as currently published.
 */
export async function getNetworkTrends(filters: NetworkFilters = EMPTY_FILTERS) {
  await requireView(VIEW_PERMISSIONS.network);
  const [snapshot, history] = await Promise.all([
    readConfirmedNetworkSnapshot(),
    readNetworkChangesDocument().catch(() => null),
  ]);
  if (!snapshot || !history || !Array.isArray(history.changes) || Date.parse(history.builtAt) !== snapshot.publishedAt.getTime()) return null;

  const routes = new Map(snapshot.routes.map((route) => [route.code, route]));
  const filtering = hasActiveFilters(filters);
  const months = new Map<string, ChangeMonth>();
  let recorded = 0;
  for (const change of history.changes) {
    const { routeCode: code, date, type } = change;
    if (!observationDate.safeParse(date).success || (type !== "new" && type !== "changed")) continue;
    recorded++;
    const route = routes.get(code);
    if (filtering && !(route && matchesRouteFilters(route, filters))) continue;
    const month = date.slice(0, 7);
    const entry = months.get(month) ?? { month, first: 0, changed: 0, events: [] };
    if (type === "new") entry.first++;
    else entry.changed++;
    entry.events.push({
      code,
      color: route?.color ?? null,
      listed: route?.listed !== false,
      date,
      type,
      what: CHANGE_LABELS.every(([key]) => change[key] === undefined)
        ? null
        : CHANGE_LABELS.filter(([key]) => change[key]).map(([, label]) => label),
    });
    months.set(month, entry);
  }
  for (const { events } of months.values()) {
    events.sort((a, b) => b.date.localeCompare(a.date) || a.code.localeCompare(b.code, "es", { numeric: true }));
  }
  return { recorded, months: [...months.values()].sort((a, b) => b.month.localeCompare(a.month)) };
}

export async function getNetworkOverview(filters: NetworkFilters = EMPTY_FILTERS): Promise<NetworkOverview | null> {
  await requireView(VIEW_PERMISSIONS.network);
  const snapshot = await readConfirmedNetworkSnapshot();
  if (!snapshot) return null;

  const { publishedAt, isStale } = snapshot;
  const { routes: allRoutes, stops: allStops, schedules: allSchedules } = withoutRetiredRoutes(snapshot);
  const filtering = hasActiveFilters(filters);
  const routes = filtering ? allRoutes.filter((r) => matchesRouteFilters(r, filters)) : allRoutes;
  const allowedRouteCodes = filtering ? new Set(routes.map((r) => r.code)) : null;
  const stops = allStops === null
    ? null
    : filtering
      ? filterStopsByNetwork(allStops, allowedRouteCodes, filters)
      : allStops;
  const schedules = allSchedules === null
    ? []
    : allowedRouteCodes
      ? allSchedules.filter((s) => allowedRouteCodes.has(s.routeCode))
      : allSchedules;

  const directions = routes.flatMap((route) =>
    route.destinations.map((d) => ({ ...d, code: route.code, color: route.color })),
  );
  const directionStops = routes.reduce((total, route) => total + route.stops, 0);

  const allComunas = new Set<string>();
  for (const stop of allStops ?? []) {
    if (stop.comuna) allComunas.add(stop.comuna);
  }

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
    isStale,
    filters,
    scope: {
      totalListedRoutes: allRoutes.length,
      totalStops: allStops?.length ?? null,
      totalComunas: allStops ? allComunas.size : null,
      hasStopsData: allStops !== null,
      hasSchedulesData: allSchedules !== null,
    },
    totals: {
      routes: routes.length,
      retired: snapshot.routes.filter((r) => r.listed === false && matchesRouteFilters(r, filters)).length,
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
    lengthBins: directions.length
      ? histogram(
        directions.map((d) => d.meters / 1000),
        4,
        12,
      )
      : [],
    longest: [...directions]
      .sort((a, b) => b.meters - a.meters)
      .slice(0, 8)
      .map((d) => ({ code: d.code, direction: d.direction, destination: d.destination, meters: d.meters, color: d.color })),
    serviceByHour,
  };
}

// ------------------------------------------------------------------ comparison

export type NetworkComparison = {
  publishedAt: Date;
  isStale: boolean;
  mode: CompareMode;
  filters: NetworkFilters;
  hasStopsData: boolean;
  hasSchedulesData: boolean;
  availableOperators: string[];
  availableComunas: string[];
  selectedA: string | null;
  selectedB: string | null;
  rows: ComparisonMetricRow[];
  operatorA: OperatorComparisonProfile | null;
  operatorB: OperatorComparisonProfile | null;
  comunaA: ComunaComparisonProfile | null;
  comunaB: ComunaComparisonProfile | null;
  sharedRoutes: { code: string; operator: string | null; color: string | null }[];
};

export async function getNetworkComparison(options: {
  mode: CompareMode;
  a?: string | null;
  b?: string | null;
  filters?: NetworkFilters;
}): Promise<NetworkComparison | null> {
  await requireView(VIEW_PERMISSIONS.networkCompare);
  const snapshot = await readConfirmedNetworkSnapshot();
  if (!snapshot) return null;

  const filters = options.filters ?? EMPTY_FILTERS;
  const { publishedAt, isStale } = snapshot;
  const { routes: allRoutes, stops: allStops, schedules: allSchedules } = withoutRetiredRoutes(snapshot);

  // Scope the comparison by the complementary global filter:
  // - comparing operators can be scoped to a comuna
  // - comparing comunas can be scoped to an operator
  const scopedRoutes = options.mode === "operators"
    ? (filters.comuna ? allRoutes.filter((r) => r.comunas.includes(filters.comuna!)) : allRoutes)
    : (filters.operator ? allRoutes.filter((r) => normalizeOperator(r.operator) === filters.operator) : allRoutes);
  const allowedRouteCodes = new Set(scopedRoutes.map((r) => r.code));
  const scopedStops = allStops === null
    ? null
    : options.mode === "operators"
      ? (filters.comuna ? allStops.filter((s) => s.comuna === filters.comuna) : allStops)
      : (filters.operator ? filterStopsByNetwork(allStops, allowedRouteCodes, { operator: filters.operator, comuna: null }) : allStops);
  const scopedSchedules = allSchedules === null
    ? null
    : allSchedules.filter((s) => allowedRouteCodes.has(s.routeCode));

  const availableOperators = [...new Set(scopedRoutes.map((r) => normalizeOperator(r.operator)))].sort((x, y) => x.localeCompare(y, "es"));
  const comunaSet = new Set<string>();
  for (const r of scopedRoutes) {
    for (const c of r.comunas) comunaSet.add(c);
  }
  for (const s of scopedStops ?? []) {
    if (s.comuna) comunaSet.add(s.comuna);
  }
  const availableComunas = [...comunaSet].sort((x, y) => x.localeCompare(y, "es"));

  if (options.mode === "operators") {
    const selectedA = options.a && availableOperators.includes(options.a)
      ? options.a
      : availableOperators[0] ?? null;
    const selectedB = options.b && availableOperators.includes(options.b) && options.b !== selectedA
      ? options.b
      : availableOperators.find((name) => name !== selectedA) ?? null;

    const operatorA = selectedA ? buildOperatorProfile(selectedA, scopedRoutes, scopedStops, scopedSchedules) : null;
    const operatorB = selectedB ? buildOperatorProfile(selectedB, scopedRoutes, scopedStops, scopedSchedules) : null;
    const rows = operatorA && operatorB ? buildOperatorComparisonRows(operatorA, operatorB) : [];

    return {
      publishedAt,
      isStale,
      mode: "operators",
      filters,
      hasStopsData: allStops !== null,
      hasSchedulesData: allSchedules !== null,
      availableOperators,
      availableComunas,
      selectedA,
      selectedB,
      rows,
      operatorA,
      operatorB,
      comunaA: null,
      comunaB: null,
      sharedRoutes: [],
    };
  }

  const selectedA = options.a && availableComunas.includes(options.a)
    ? options.a
    : availableComunas[0] ?? null;
  const selectedB = options.b && availableComunas.includes(options.b) && options.b !== selectedA
    ? options.b
    : availableComunas.find((name) => name !== selectedA) ?? null;

  const comunaA = selectedA ? buildComunaProfile(selectedA, scopedRoutes, scopedStops, scopedSchedules) : null;
  const comunaB = selectedB ? buildComunaProfile(selectedB, scopedRoutes, scopedStops, scopedSchedules) : null;
  const rows = comunaA && comunaB ? buildComunaComparisonRows(comunaA, comunaB) : [];
  const sharedRoutes = selectedA && selectedB ? sharedRoutesBetweenComunas(scopedRoutes, selectedA, selectedB) : [];

  return {
    publishedAt,
    isStale,
    mode: "comunas",
    filters,
    hasStopsData: allStops !== null,
    hasSchedulesData: allSchedules !== null,
    availableOperators,
    availableComunas,
    selectedA,
    selectedB,
    rows,
    operatorA: null,
    operatorB: null,
    comunaA,
    comunaB,
    sharedRoutes,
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
  permission: ViewPermission = VIEW_PERMISSIONS.routes,
  filters: NetworkFilters = EMPTY_FILTERS,
): Promise<RouteListItem[]> {
  await requireView(permission);
  const all = await readNetworkRoutes();
  const filtered = hasActiveFilters(filters) ? all.filter((r) => matchesRouteFilters(r, filters)) : all;
  return filtered.map(({ code, operator, color, destinations, meters, stops, comunas, listed }) => ({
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

/** Rows of the stops table that are sent to the browser. */
const MAX_STOP_ROWS = 600;

/** The most served stops that match, with how many routes pass through each. */
export async function listStopsForAnalysis(filters: NetworkFilters = EMPTY_FILTERS, search = "", limit = MAX_STOP_ROWS) {
  await requireView(VIEW_PERMISSIONS.networkStops);
  const [allStops, allRoutes] = await Promise.all([readNetworkStops(), readNetworkRoutes()]);
  const { routes, stops } = withoutRetiredRoutes({ routes: allRoutes, stops: allStops, schedules: null });
  const allowedRouteCodes = hasActiveFilters(filters)
    ? new Set(routes.filter((r) => matchesRouteFilters(r, filters)).map((r) => r.code))
    : null;
  const scoped = hasActiveFilters(filters) ? filterStopsByNetwork(stops!, allowedRouteCodes, filters) : stops!;
  const served = (s: ServingStop) => s.routes.length;
  const inScope = scoped.filter((s) => s.routes.length > 0);
  const matches = inScope.filter((s) => matchesStopSearch(s, search));
  return {
    total: inScope.length,
    matched: matches.length,
    stops: matches
      .sort((a, b) => served(b) - served(a) || a.code.localeCompare(b.code))
      .slice(0, limit)
      .map((s) => ({ code: s.code, name: s.name, comuna: s.comuna, routes: served(s) })),
  };
}

export async function listOperatorsForAnalysis(filters: NetworkFilters = EMPTY_FILTERS) {
  await requireView(VIEW_PERMISSIONS.networkOperators);
  const { routes } = withoutRetiredRoutes({ routes: await readNetworkRoutes(), stops: null, schedules: null });
  const scoped = hasActiveFilters(filters) ? routes.filter((r) => matchesRouteFilters(r, filters)) : routes;
  return operatorsOf(scoped);
}

export async function listScheduleWindows(filters: NetworkFilters = EMPTY_FILTERS) {
  await requireView(VIEW_PERMISSIONS.networkTimes);
  const [allSchedules, allRoutes] = await Promise.all([readNetworkSchedules(), readNetworkRoutes()]);
  const { routes, schedules } = withoutRetiredRoutes({ routes: allRoutes, stops: null, schedules: allSchedules });
  const allowedRouteCodes = hasActiveFilters(filters)
    ? new Set(routes.filter((r) => matchesRouteFilters(r, filters)).map((r) => r.code))
    : null;
  const scoped = allowedRouteCodes ? schedules!.filter((s) => allowedRouteCodes.has(s.routeCode)) : schedules!;
  return scoped.map((s) => ({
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
