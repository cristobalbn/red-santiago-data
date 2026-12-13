import "server-only";

import { z } from "zod";

import { getNetworkOverview, getRouteDetail } from "@/features/network/server/queries";
import { listRecentRuns } from "@/features/pipelines/server/queries";
import { getLatestQuality } from "@/features/quality/server/queries";
import { type Permission, VIEW_PERMISSIONS } from "@/server/auth/permissions";

/**
 * Read-only tools. Each one needs the permission of the page that shows the same
 * figures, reads through that page's query (which checks again) and returns a
 * projection: never a raw document, never diagnostic text (decision 027).
 */
export type AssistantTool = {
  name: string;
  description: string;
  permission: Permission;
  input: z.ZodType<Record<string, string>>;
  jsonSchema: { type: "object"; properties: Record<string, { type: "string"; description: string }>; required: string[] };
  source: (input: Record<string, string>) => { label: string; href: string };
  run: (input: Record<string, string>) => Promise<unknown>;
};

const noInput = { input: z.object({}), jsonSchema: { type: "object" as const, properties: {}, required: [] } };
const km = (meters: number) => Math.round(meters / 100) / 10;
const day = (date: Date) => date.toLocaleDateString("sv-SE", { timeZone: "America/Santiago" });

export const TOOLS: AssistantTool[] = [
  {
    name: "resumen_red",
    description: "Cifras de la red vigente: recorridos, paraderos, comunas, operadores y recorridos más largos.",
    permission: VIEW_PERMISSIONS.network,
    ...noInput,
    source: () => ({ label: "Análisis de la red", href: "/network" }),
    async run() {
      const data = await getNetworkOverview();
      if (!data) return { disponible: false };
      return {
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
    permission: VIEW_PERMISSIONS.routes,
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
    permission: VIEW_PERMISSIONS.quality,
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
    description: "Últimas ejecuciones del barrido que trae los datos: estado, recorridos procesados y cambios.",
    permission: VIEW_PERMISSIONS.pipelines,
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
        conProblemas: run.stats.failedRoutes?.map((route) => route.code) ?? null,
      }));
    },
  },
];
