/** Pure URL filter helpers and predicates for /network and /routes. */

export const UNASSIGNED_OPERATOR = "Sin operador";

export type NetworkFilters = {
  operator: string | null;
  comuna: string | null;
};

export type SearchParamsInput =
  | URLSearchParams
  | { get(name: string): string | null }
  | Record<string, string | string[] | undefined>
  | undefined;

function readParam(input: SearchParamsInput, key: string): string | null {
  if (!input) return null;
  const raw = "get" in input && typeof input.get === "function"
    ? input.get(key)
    : (input as Record<string, string | string[] | undefined>)[key];
  const value = Array.isArray(raw) ? raw[0] : raw;
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export function parseNetworkFilters(input: SearchParamsInput): NetworkFilters {
  return {
    operator: readParam(input, "operator"),
    comuna: readParam(input, "comuna"),
  };
}

/** The longest search the CSV export accepts. */
export const MAX_SEARCH_LENGTH = 120;

export function parseStopSearch(input: SearchParamsInput): string {
  return readParam(input, "q")?.slice(0, MAX_SEARCH_LENGTH) ?? "";
}

/** Ignores case and accents: "maipu" is "Maipú". */
export const foldText = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export function matchesStopSearch(stop: { code: string; name: string | null }, search: string): boolean {
  const term = foldText(search.trim());
  return !term || foldText(`${stop.name ?? ""} ${stop.code}`).includes(term);
}

export function hasActiveFilters(filters: NetworkFilters): boolean {
  return Boolean(filters.operator || filters.comuna);
}

export function buildNetworkSearchParams(filters: NetworkFilters, base?: URLSearchParams): URLSearchParams {
  const params = new URLSearchParams(base?.toString() ?? "");
  if (filters.operator) params.set("operator", filters.operator);
  else params.delete("operator");
  if (filters.comuna) params.set("comuna", filters.comuna);
  else params.delete("comuna");
  return params;
}

export function withNetworkFilters(href: string, filters: NetworkFilters): string {
  const params = buildNetworkSearchParams(filters);
  const query = params.toString();
  return query ? `${href}?${query}` : href;
}

export function normalizeOperator(operator: string | null | undefined): string {
  return operator?.trim() || UNASSIGNED_OPERATOR;
}

export function matchesRouteFilters(
  route: { operator: string | null; comunas: string[] },
  filters: NetworkFilters,
): boolean {
  if (filters.operator && normalizeOperator(route.operator) !== filters.operator) return false;
  if (filters.comuna && !route.comunas.includes(filters.comuna)) return false;
  return true;
}

export function filterStopsByNetwork<T extends { comuna: string | null; routes: string[] }>(
  stops: T[],
  allowedRouteCodes: ReadonlySet<string> | null,
  filters: NetworkFilters,
): (T & { routes: string[] })[] {
  const out: (T & { routes: string[] })[] = [];
  for (const stop of stops) {
    if (filters.comuna && stop.comuna !== filters.comuna) continue;
    if (allowedRouteCodes) {
      const matchingRoutes = stop.routes.filter((code) => allowedRouteCodes.has(code));
      if (matchingRoutes.length === 0) continue;
      out.push({ ...stop, routes: matchingRoutes });
    } else {
      out.push(stop);
    }
  }
  return out;
}

/**
 * Figures cover current routes only: drops the retired ones, also from the routes of
 * each stop and from the schedules. The route finder and the detail pages keep them.
 */
export function withoutRetiredRoutes<
  R extends { code: string; listed?: boolean },
  S extends { routes: string[] },
  W extends { routeCode: string },
>(network: { routes: R[]; stops: S[] | null; schedules: W[] | null }) {
  const retired = new Set(network.routes.filter((route) => route.listed === false).map((route) => route.code));
  return {
    routes: network.routes.filter((route) => !retired.has(route.code)),
    stops: network.stops?.map((stop) => ({ ...stop, routes: stop.routes.filter((code) => !retired.has(code)) })) ?? null,
    schedules: network.schedules?.filter((schedule) => !retired.has(schedule.routeCode)) ?? null,
  };
}

export function buildExportUrl(
  dataset: "overview" | "routes" | "finder" | "stops" | "operators" | "compare",
  filters: NetworkFilters,
  extra?: Record<string, string | null | undefined>,
): string {
  const params = buildNetworkSearchParams(filters);
  params.set("dataset", dataset);
  for (const [key, value] of Object.entries(extra ?? {})) {
    const trimmed = value?.trim();
    if (trimmed) params.set(key, trimmed);
  }
  return `/api/network/export?${params.toString()}`;
}
