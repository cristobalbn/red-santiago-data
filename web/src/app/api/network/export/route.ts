import { connection } from "next/server";
import { z } from "zod";

import {
  buildComunaComparisonRows,
  buildComunaProfile,
  buildOperatorComparisonRows,
  buildOperatorProfile,
} from "@/features/network/compare";
import {
  filterStopsByNetwork,
  hasActiveFilters,
  matchesRouteFilters,
  normalizeOperator,
  parseNetworkFilters,
} from "@/features/network/filters";
import { readConfirmedNetworkSnapshot } from "@/features/network/server/queries";
import { toCsv } from "@/lib/csv-export";
import { hasPermission, VIEW_PERMISSIONS } from "@/server/auth/permissions";
import { getCurrentUser } from "@/server/auth/session";
import { db } from "@/server/db/client";
import { auditLogs } from "@/server/db/schema";

const NO_CACHE_HEADERS = {
  "Cache-Control": "private, no-store",
  Pragma: "no-cache",
  "X-Content-Type-Options": "nosniff",
} as const;

/** Each dataset needs the permission of the page it is exported from. */
const DATASET_PERMISSION = {
  overview: VIEW_PERMISSIONS.network,
  compare: VIEW_PERMISSIONS.networkCompare,
  stops: VIEW_PERMISSIONS.networkStops,
  routes: VIEW_PERMISSIONS.networkRoutes,
  operators: VIEW_PERMISSIONS.networkOperators,
  /** The route finder, /routes. */
  finder: VIEW_PERMISSIONS.routes,
} as const;

const querySchema = z.object({
  dataset: z.enum(["overview", "routes", "finder", "stops", "operators", "compare"]).default("routes"),
  q: z.string().trim().max(120).optional(),
  mode: z.enum(["operators", "comunas"]).optional(),
  a: z.string().trim().max(120).optional(),
  b: z.string().trim().max(120).optional(),
});

const normalizeText = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
const round1 = (value: number) => Math.round(value * 10) / 10;

type CsvCell = string | number | boolean | null | undefined;

export async function GET(request: Request) {
  await connection();
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401, headers: NO_CACHE_HEADERS });
  const url = new URL(request.url);
  const parsed = querySchema.safeParse({
    dataset: url.searchParams.get("dataset") ?? undefined,
    q: url.searchParams.get("q") ?? undefined,
    mode: url.searchParams.get("mode") ?? undefined,
    a: url.searchParams.get("a") ?? undefined,
    b: url.searchParams.get("b") ?? undefined,
  });
  if (!parsed.success) {
    return Response.json({ error: "invalid_parameters" }, { status: 400, headers: NO_CACHE_HEADERS });
  }

  if (!hasPermission(user.permissions, DATASET_PERMISSION[parsed.data.dataset])) {
    return Response.json({ error: "forbidden" }, { status: 403, headers: NO_CACHE_HEADERS });
  }

  const snapshot = await readConfirmedNetworkSnapshot();
  if (!snapshot) {
    return Response.json({ error: "not_found" }, { status: 404, headers: NO_CACHE_HEADERS });
  }

  const filters = parseNetworkFilters(url.searchParams);
  const filtering = hasActiveFilters(filters);
  const { dataset, q, mode, a, b } = parsed.data;
  const searchTerm = q ? normalizeText(q) : "";
  const publishedIso = snapshot.publishedAt.toISOString();

  let filename = `red-santiago-${dataset}.csv`;
  let header: string[];
  let rows: CsvCell[][];

  if (dataset === "overview" || dataset === "routes" || dataset === "finder") {
    const filteredRoutes = snapshot.routes.filter((route) => {
      if (filtering && !matchesRouteFilters(route, filters)) return false;
      if (!searchTerm) return true;
      return (
        normalizeText(route.code).includes(searchTerm) ||
        route.destinations.some((d) => normalizeText(d.destination ?? "").includes(searchTerm)) ||
        route.comunas.some((c) => normalizeText(c).includes(searchTerm))
      );
    });
    filename = dataset === "overview" ? "red-santiago-resumen.csv" : "red-santiago-recorridos.csv";
    header = ["Código", "Operador", "Estado", "Ida hacia", "Regreso hacia", "Largo (km)", "Paraderos", "Comunas", "Publicado"];
    rows = filteredRoutes.map((route) => [
      route.code,
      normalizeOperator(route.operator),
      route.listed === false ? "Dado de baja" : "Listado",
      route.destinations.find((d) => d.direction === "ida")?.destination ?? null,
      route.destinations.find((d) => d.direction === "regreso")?.destination ?? null,
      round1(route.meters / 1000),
      route.stops,
      route.comunas.join(", "),
      publishedIso,
    ]);
  } else if (dataset === "stops") {
    if (snapshot.stops === null) {
      return Response.json({ error: "not_found" }, { status: 404, headers: NO_CACHE_HEADERS });
    }
    const allowedRouteCodes = filtering
      ? new Set(snapshot.routes.filter((r) => matchesRouteFilters(r, filters)).map((r) => r.code))
      : null;
    const scopedStops = filtering
      ? filterStopsByNetwork(snapshot.stops, allowedRouteCodes, filters)
      : snapshot.stops;
    const filteredStops = scopedStops
      .filter((s) => s.routes.length > 0)
      .filter((s) => !searchTerm || normalizeText(`${s.name ?? ""} ${s.code}`).includes(searchTerm))
      .sort((x, y) => y.routes.length - x.routes.length || x.code.localeCompare(y.code));

    filename = "red-santiago-paraderos.csv";
    header = ["Código", "Paradero", "Comuna", "Eje", "Recorridos (cantidad)", "Recorridos", "Publicado"];
    rows = filteredStops.map((stop) => [
      stop.code,
      stop.name,
      stop.comuna,
      stop.axis,
      stop.routes.length,
      stop.routes.join(", "),
      publishedIso,
    ]);
  } else if (dataset === "operators") {
    const filteredRoutes = filtering
      ? snapshot.routes.filter((r) => matchesRouteFilters(r, filters))
      : snapshot.routes;
    const names = [...new Set(filteredRoutes.map((r) => normalizeOperator(r.operator)))].sort((x, y) => x.localeCompare(y, "es"));
    const profiles = names.map((name) =>
      buildOperatorProfile(name, filteredRoutes, snapshot.stops, snapshot.schedules),
    );
    filename = "red-santiago-operadores.csv";
    header = [
      "Operador",
      "Recorridos listados",
      "Dados de baja",
      "Sentidos",
      "Trazado total (km)",
      "Largo promedio por sentido (km)",
      "Paraderos atendidos",
      "Comunas cubiertas",
      "Publicado",
    ];
    rows = profiles.map((p) => [
      p.name,
      p.listedRoutes,
      p.retiredRoutes,
      p.directions,
      round1(p.meters / 1000),
      p.avgDirectionMeters === null ? null : round1(p.avgDirectionMeters / 1000),
      p.stops,
      p.comunas,
      publishedIso,
    ]);
  } else {
    const compareMode = mode ?? "comunas";
    const scopedRoutes = compareMode === "operators"
      ? (filters.comuna ? snapshot.routes.filter((r) => r.comunas.includes(filters.comuna!)) : snapshot.routes)
      : (filters.operator ? snapshot.routes.filter((r) => normalizeOperator(r.operator) === filters.operator) : snapshot.routes);
    const allowedRouteCodes = new Set(scopedRoutes.map((r) => r.code));
    const scopedStops = snapshot.stops === null
      ? null
      : compareMode === "operators"
        ? (filters.comuna ? snapshot.stops.filter((s) => s.comuna === filters.comuna) : snapshot.stops)
        : (filters.operator ? filterStopsByNetwork(snapshot.stops, allowedRouteCodes, { operator: filters.operator, comuna: null }) : snapshot.stops);
    const scopedSchedules = snapshot.schedules === null
      ? null
      : snapshot.schedules.filter((s) => allowedRouteCodes.has(s.routeCode));

    const candidates = compareMode === "operators"
      ? [...new Set(scopedRoutes.map((r) => normalizeOperator(r.operator)))].sort((x, y) => x.localeCompare(y, "es"))
      : [...new Set([...scopedRoutes.flatMap((r) => r.comunas), ...(scopedStops ?? []).map((s) => s.comuna).filter(Boolean) as string[]])].sort((x, y) => x.localeCompare(y, "es"));

    const entityA = a && candidates.includes(a) ? a : candidates[0] ?? null;
    const entityB = b && candidates.includes(b) && b !== entityA
      ? b
      : candidates.find((c) => c !== entityA) ?? null;

    if (!entityA || !entityB) {
      return Response.json({ error: "not_found" }, { status: 404, headers: NO_CACHE_HEADERS });
    }

    const comparisonRows = compareMode === "operators"
      ? buildOperatorComparisonRows(
        buildOperatorProfile(entityA, scopedRoutes, scopedStops, scopedSchedules),
        buildOperatorProfile(entityB, scopedRoutes, scopedStops, scopedSchedules),
      )
      : buildComunaComparisonRows(
        buildComunaProfile(entityA, scopedRoutes, scopedStops, scopedSchedules),
        buildComunaProfile(entityB, scopedRoutes, scopedStops, scopedSchedules),
      );

    filename = `red-santiago-comparacion-${compareMode}.csv`;
    header = ["Indicador", entityA, entityB, "Diferencia", "Definición", "Publicado"];
    rows = comparisonRows.map((row) => [
      row.label,
      row.valueA,
      row.valueB,
      row.delta === "—" ? null : row.delta,
      row.definition,
      publishedIso,
    ]);
  }

  await db().insert(auditLogs).values({
    userId: user.id,
    action: "network.export_csv",
    entity: "network_export",
    entityId: dataset,
    metadata: {
      dataset,
      operator: filters.operator,
      comuna: filters.comuna,
      query: q ?? null,
      mode: mode ?? null,
      a: a ?? null,
      b: b ?? null,
      rowCount: rows.length,
      publishedAt: publishedIso,
    },
  });

  const csv = toCsv(header, rows);
  return new Response(csv, {
    status: 200,
    headers: {
      ...NO_CACHE_HEADERS,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
