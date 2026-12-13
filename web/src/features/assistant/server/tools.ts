import "server-only";

import { z } from "zod";

import { type NetworkFilters, withNetworkFilters } from "@/features/network/filters";
import {
  getNetworkComparison,
  getNetworkFilterOptions,
  getNetworkOverview,
  getNetworkPublicationMeta,
  getRouteDetail,
  getStopPage,
  listOperatorsForAnalysis,
} from "@/features/network/server/queries";
import { listRecentRuns } from "@/features/pipelines/server/queries";
import { getLatestQuality } from "@/features/quality/server/queries";
import { hasPermission, type Permission, VIEW_PERMISSIONS } from "@/server/auth/permissions";

/**
 * Read-only tools. Each one needs the permission of the page that shows the same
 * figures (any of them, when the page accepts several), reads through that page's query (which checks again) and returns a
 * projection: never a raw document, never diagnostic text (decision 027).
 */
export type AssistantTool = {
  name: string;
  description: string;
  /** Any of them, as for the page (`config/access.ts`). */
  permissions: readonly Permission[];
  input: z.ZodType<Record<string, string>>;
  jsonSchema: {
    type: "object";
    properties: Record<string, { type: "string"; description: string; enum?: string[] }>;
    required: string[];
  };
  source: (input: Record<string, string>, result: unknown) => { label: string; href: string };
  /** `granted` only narrows the projection; access itself is checked by the agent and the query. */
  run: (input: Record<string, string>, granted: readonly string[]) => Promise<unknown>;
};

const noInput = { input: z.object({}), jsonSchema: { type: "object" as const, properties: {}, required: [] } };
const km = (meters: number) => Math.round(meters / 100) / 10;
const day = (date: Date) => date.toLocaleDateString("sv-SE", { timeZone: "America/Santiago" });
const clip = (text: string | null, max: number) => (text && text.length > max ? `${text.slice(0, max)}…` : text);
/** To find a name however it was typed: "maipu" is "Maipú". */
const fold = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").trim().toLowerCase();

const NO_FILTERS: NetworkFilters = { operator: null, comuna: null };

/** The same two filters the analysis pages have; the model often sends the unused one empty. */
const filterFields = {
  input: z.object({ comuna: z.string().trim().max(60).optional(), operador: z.string().trim().max(60).optional() })
    .transform((input) => Object.fromEntries(Object.entries(input).filter(([, value]) => value)) as Record<string, string>),
  jsonSchema: {
    type: "object" as const,
    properties: {
      comuna: { type: "string" as const, description: "Solo si la pregunta nombra una comuna" },
      operador: { type: "string" as const, description: "Solo si la pregunta nombra una empresa operadora" },
    },
    required: [],
  },
};

/** Published names only: an unknown one must never fall back to the whole network. */
async function resolveFilters({ comuna, operador }: Record<string, string>) {
  if (!comuna && !operador) return { filters: NO_FILTERS };
  const options = await getNetworkFilterOptions();
  const match = (names: string[], wanted?: string) => (wanted ? names.find((name) => fold(name) === fold(wanted)) : null);
  const filters = { comuna: match(options.comunas, comuna), operator: match(options.operators, operador) };
  if (filters.comuna === undefined) return { unknown: { encontrado: false, comunasDisponibles: options.comunas.slice(0, 60) } };
  if (filters.operator === undefined) return { unknown: { encontrado: false, operadoresDisponibles: options.operators.slice(0, 60) } };
  return { filters: filters as NetworkFilters };
}

/** Says what a filtered figure covers, so the answer does not read it as the whole network. */
const scopeOf = ({ comuna, operator }: NetworkFilters) =>
  comuna || operator
    ? { filtro: { comuna, operador: operator }, ...(comuna && { alcance: "Recorridos que pasan por la comuna; sus kilómetros son del recorrido completo." }) }
    : {};

const filteredSource = (label: string, href: string, result: unknown) => {
  const { filtro } = result as { filtro?: { comuna: string | null; operador: string | null } };
  // Added here, not left to the model: the kilometres are not those inside the comuna.
  const note = filtro?.comuna ? ` (recorridos que pasan por ${filtro.comuna}, con sus km completos)` : "";
  return { label: `${label}${note}`, href: withNetworkFilters(href, filtro ? { comuna: filtro.comuna, operator: filtro.operador } : NO_FILTERS) };
};

export const TOOLS: AssistantTool[] = [
  {
    name: "resumen_red",
    description: "Totales de la red vigente, o de una comuna o empresa operadora: cuántos recorridos, paraderos, comunas y kilómetros hay, comunas con más paraderos y recorridos más largos.",
    permissions: [VIEW_PERMISSIONS.network],
    ...filterFields,
    source: (_input, result) => filteredSource("Análisis de la red", "/network", result),
    async run(input) {
      const { filters, unknown } = await resolveFilters(input);
      if (!filters) return unknown;
      const data = await getNetworkOverview(filters);
      if (!data) return { disponible: false };
      return {
        ...scopeOf(filters),
        kilometrosDeTrazado: km(data.totals.meters),
        publicado: day(data.publishedAt),
        desactualizado: data.isStale,
        recorridosVigentes: data.totals.routes,
        recorridosDadosDeBaja: data.totals.retired,
        paraderos: data.totals.stops,
        comunas: data.totals.comunas,
        operadores: data.operators.slice(0, 15).map(({ name, routes, meters }) => ({ nombre: name, recorridos: routes, km: km(meters) })),
        comunasConMasParaderos: data.comunas.toSorted((a, b) => b.stops - a.stops).slice(0, 10)
          .map(({ comuna, stops, routes }) => ({ comuna, paraderos: stops, recorridos: routes })),
        recorridosMasLargos: data.longest.slice(0, 5)
          .map(({ code, direction, meters }) => ({ recorrido: code, sentido: direction, km: km(meters) })),
      };
    },
  },
  {
    name: "detalle_recorrido",
    description: "Operador, destinos, largo, paraderos y horarios de un recorrido, por su código (por ejemplo 101 o B02).",
    permissions: [VIEW_PERMISSIONS.routes],
    input: z.object({ codigo: z.string().regex(/^[A-Za-z0-9-]{1,10}$/) }),
    jsonSchema: { type: "object", properties: { codigo: { type: "string", description: "Código del recorrido" } }, required: ["codigo"] },
    source: ({ codigo }) => ({ label: `Recorrido ${codigo}`, href: `/routes/${encodeURIComponent(codigo)}` }),
    async run({ codigo }) {
      const route = await getRouteDetail(codigo);
      if (!route) return { encontrado: false };
      return {
        recorrido: route.code,
        operador: route.operator,
        vigente: route.listed,
        vigenteDesde: route.validFrom,
        versiones: route.versionCount,
        sentidos: route.directions.map((d) => ({ sentido: d.direction, destino: d.destination, km: km(d.meters), paraderos: d.stops.length })),
        horarios: route.schedules.map(({ direction, dayType, start, end }) => ({ sentido: direction, dia: dayType, inicio: start, fin: end })),
      };
    },
  },
  {
    name: "calidad_datos",
    description: "Resultado de la última evaluación de reglas de calidad de los datos.",
    permissions: [VIEW_PERMISSIONS.quality],
    ...noInput,
    source: () => ({ label: "Calidad", href: "/quality" }),
    async run() {
      const latest = await getLatestQuality();
      if (!latest) return { disponible: false };
      return {
        evaluado: day(latest.checkedAt),
        reglas: latest.summary,
        conProblemas: latest.results.filter((r) => !r.passed).slice(0, 10).map(({ dataset, rule }) => ({ dataset, regla: rule })),
      };
    },
  },
  {
    name: "ultimas_cargas",
    description: "Últimas ejecuciones del barrido que trae los datos: estado, recorridos procesados y cambios. No incluye identificadores de carga ni la fecha de publicación.",
    permissions: [VIEW_PERMISSIONS.pipelines],
    ...noInput,
    source: () => ({ label: "Pipelines", href: "/pipelines" }),
    async run() {
      const runs = await listRecentRuns(5);
      return runs.map((run) => ({
        inicio: day(run.startedAt),
        estado: run.status,
        alcance: run.scope ?? null,
        recorridosProcesados: run.stats.routesProcessed ?? null,
        nuevos: run.stats.new ?? null,
        cambiados: run.stats.changed ?? null,
        sinCambios: run.stats.unchanged ?? null,
        recorridosConProblemas: run.stats.failedRoutes?.length ?? null,
        conProblemas: run.stats.failedRoutes?.slice(0, 15).map((route) => route.code) ?? null,
      }));
    },
  },
  {
    name: "detalle_paradero",
    description: "Nombre, comuna y recorridos que pasan por un paradero, por su código (por ejemplo PA433).",
    permissions: [VIEW_PERMISSIONS.network, VIEW_PERMISSIONS.routes],
    input: z.object({ codigo: z.string().regex(/^[A-Za-z0-9-]{1,10}$/).transform((code) => code.toUpperCase()) }),
    jsonSchema: { type: "object", properties: { codigo: { type: "string", description: "Código del paradero" } }, required: ["codigo"] },
    source: ({ codigo }) => ({ label: `Paradero ${codigo}`, href: `/stops/${encodeURIComponent(codigo)}` }),
    async run({ codigo }, granted) {
      const stop = await getStopPage(codigo);
      if (!stop) return { encontrado: false };
      // Operators and destinations of each route are route detail: they need routes:view.
      const detailed = hasPermission(granted, VIEW_PERMISSIONS.routes);
      return {
        paradero: stop.code,
        nombre: stop.name,
        comuna: stop.comuna,
        eje: stop.axis,
        cantidadDeRecorridos: stop.routes.length,
        recorridos: detailed
          ? stop.routes.slice(0, 25).map(({ code, operator, destinations }) => ({
            recorrido: code,
            operador: operator,
            destinos: destinations.map((d) => `${d.direction}: ${d.destination ?? "sin destino"}`).join("; "),
          }))
          : stop.routes.slice(0, 60).map(({ code }) => code),
      };
    },
  },
  {
    name: "cifras_por_operador",
    description: "Cuántos recorridos y kilómetros tiene cada empresa operadora, en toda la red o en una comuna.",
    permissions: [VIEW_PERMISSIONS.networkOperators],
    ...filterFields,
    source: (_input, result) => filteredSource("Empresas", "/network/operators", result),
    async run(input) {
      const { filters, unknown } = await resolveFilters(input);
      if (!filters) return unknown;
      const [operators, meta] = await Promise.all([
        listOperatorsForAnalysis(filters),
        getNetworkPublicationMeta(VIEW_PERMISSIONS.networkOperators),
      ]);
      // No operator under a filter is an answer; none at all means there is no data.
      if (!meta || (!operators.length && !filters.comuna && !filters.operator)) return { disponible: false };
      return {
        ...scopeOf(filters),
        publicado: day(meta.publishedAt),
        desactualizado: meta.isStale,
        cantidadDeOperadores: operators.length,
        // Whole kilometres, as the page shows them.
        operadores: operators.slice(0, 20).map(({ name, routes, meters }) => ({ nombre: name, recorridos: routes, km: Math.round(meters / 1000) })),
      };
    },
  },
  {
    name: "comparar",
    description: "Compara dos empresas operadoras entre sí o dos comunas entre sí: recorridos, paraderos, kilómetros y horarios.",
    permissions: [VIEW_PERMISSIONS.networkCompare],
    input: z.object({
      tipo: z.enum(["operadores", "comunas"]),
      a: z.string().trim().min(1).max(60),
      b: z.string().trim().min(1).max(60),
    }),
    jsonSchema: {
      type: "object",
      properties: {
        tipo: { type: "string", description: "Qué se compara", enum: ["operadores", "comunas"] },
        a: { type: "string", description: "Nombre del primer operador o comuna" },
        b: { type: "string", description: "Nombre del segundo operador o comuna" },
      },
      required: ["tipo", "a", "b"],
    },
    source: ({ tipo }, result) => {
      const { a, b } = result as { a?: string; b?: string };
      const mode = tipo === "operadores" ? "operators" : "comunas";
      return { label: "Comparación", href: `/network/compare${a && b ? `?${new URLSearchParams({ mode, a, b })}` : ""}` };
    },
    async run({ tipo, a, b }) {
      const mode = tipo === "operadores" ? "operators" : "comunas";
      const all = await getNetworkComparison({ mode });
      if (!all) return { disponible: false };
      const names = mode === "operators" ? all.availableOperators : all.availableComunas;
      const find = (wanted: string) => names.find((name) => fold(name) === fold(wanted));
      const first = find(a);
      const second = find(b);
      // The page falls back to other entries for an unknown name; an answer must not.
      if (!first || !second || first === second) return { encontrado: false, disponibles: names.slice(0, 60) };
      const data = await getNetworkComparison({ mode, a: first, b: second });
      if (!data) return { disponible: false };
      return {
        publicado: day(data.publishedAt),
        desactualizado: data.isStale,
        a: first,
        b: second,
        metricas: data.rows.map(({ label, formattedA, formattedB, delta }) => ({ metrica: label, a: formattedA, b: formattedB, diferenciaAMenosB: delta })),
        ...(mode === "comunas" && {
          cantidadDeRecorridosCompartidos: data.sharedRoutes.length,
          recorridosCompartidos: data.sharedRoutes.slice(0, 30).map((route) => route.code),
        }),
      };
    },
  },
  {
    name: "errores_ultima_carga",
    description: "Por qué falló la última carga de datos: mensaje de error y motivo de cada recorrido con problemas.",
    permissions: [VIEW_PERMISSIONS.monitoring],
    ...noInput,
    source: () => ({ label: "Monitoreo", href: "/monitoring" }),
    async run() {
      const [run] = await listRecentRuns(1, VIEW_PERMISSIONS.monitoring);
      if (!run) return { disponible: false };
      const failed = run.stats.failedRoutes ?? [];
      return {
        inicio: day(run.startedAt),
        estado: run.status,
        alcance: run.scope ?? null,
        error: clip(run.error, 400),
        erroresDeDescarga: run.stats.fetchErrors ?? null,
        erroresDeContrato: run.stats.contractErrors ?? null,
        recorridosConProblemas: failed.length,
        detalle: failed.slice(0, 15).map(({ code, status, detail }) => ({ recorrido: code, estado: status, motivo: clip(detail, 150) })),
      };
    },
  },
];
