import { Route } from "lucide-react";
import Link from "next/link";

import { EmptyState } from "@/components/empty-state";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { VIEW_PERMISSIONS } from "@/server/auth/permissions";
import { can } from "@/server/auth/session";

import { buildExportUrl, hasActiveFilters, type NetworkFilters } from "../../filters";
import {
  getNetworkPublicationMeta,
  listNetworkRoutes,
  listOperatorsForAnalysis,
  listScheduleWindows,
  listStopsForAnalysis,
} from "../../server/queries";
import { type IndicatorDefinition, PublicationMetaBar } from "../publication-meta";
import { OperatorsAnalysis } from "./operators-analysis";
import { RoutesAnalysis } from "./routes-analysis";
import { StopsAnalysis } from "./stops-analysis";
import { TimesAnalysis } from "./times-analysis";

const EMPTY_FILTERS: NetworkFilters = { operator: null, comuna: null };

const RETIRED = "Solo los vigentes: excluye los que red.cl dejó de publicar, igual que el resumen.";

const STOP_DEFINITIONS: readonly IndicatorDefinition[] = [
  { term: "Paraderos", description: "Paraderos de la publicación por los que pasa al menos un recorrido." },
  { term: "Recorridos", description: "Cantidad de recorridos vigentes que pasan por el paradero, según red.cl." },
  { term: "Comuna", description: "La que publica red.cl; muestra «—» cuando falta." },
];

const ROUTE_DEFINITIONS: readonly IndicatorDefinition[] = [
  { term: "Recorridos", description: RETIRED },
  { term: "Largo", description: "Kilómetros del trazado del sentido más largo (ida o regreso); no suma ambos." },
  { term: "Paraderos", description: "Paraderos de ida y regreso sumados." },
  { term: "Zona", description: "Letra inicial del código del recorrido; sin letra, Troncal." },
];

const OPERATOR_DEFINITIONS: readonly IndicatorDefinition[] = [
  { term: "Recorridos", description: RETIRED },
  { term: "Kilómetros", description: "Suma del trazado de todos los sentidos de sus recorridos." },
];

const TIME_DEFINITIONS: readonly IndicatorDefinition[] = [
  { term: "Ventana horaria", description: "Horario publicado por red.cl para un sentido y tipo de día; no son salidas observadas." },
  { term: "Primera y última salida", description: "La más temprana y la más tardía de las ventanas, con el día de servicio desde las 04:00." },
  { term: "Horas de servicio", description: "Duración promedio de las ventanas por sentido." },
];

function describeTabScope(filters: NetworkFilters, label: string, count: number): string {
  const parts: string[] = [];
  if (filters.operator) parts.push(`operador «${filters.operator}»`);
  if (filters.comuna) parts.push(`comuna «${filters.comuna}»`);
  if (parts.length > 0) {
    return `Alcance filtrado (${parts.join(" · ")}): ${count.toLocaleString("es-CL")} ${label}.`;
  }
  return `Alcance: ${count.toLocaleString("es-CL")} ${label} en la publicación confirmada.`;
}

function NoData({ filtered, clearHref }: { filtered?: boolean; clearHref?: string }) {
  return (
    <EmptyState
      icon={Route}
      title={filtered ? "Ningún registro coincide con los filtros" : "Aún no hay datos de la red"}
      description={
        filtered
          ? "Prueba quitando el operador o la comuna seleccionados para volver a ver los datos publicados."
          : "La red aparecerá cuando el pipeline diario publique su primera versión."
      }
      action={
        filtered && clearHref ? (
          <Link href={clearHref} className={buttonVariants({ variant: "outline", size: "sm" })}>
            Limpiar filtros
          </Link>
        ) : undefined
      }
    />
  );
}

function describeStopScope(filters: NetworkFilters, search: string, total: number, matched: number, shown: number): string {
  const parts = [describeTabScope(filters, "paraderos", total)];
  const count = matched.toLocaleString("es-CL");
  if (search) parts.push(`${count} ${matched === 1 ? "coincide" : "coinciden"} con «${search}».`);
  if (matched > shown) {
    parts.push(search
      ? `La tabla muestra las ${shown} coincidencias con más recorridos; el CSV las incluye todas.`
      : `La tabla muestra los ${shown} con más recorridos; la búsqueda los revisa todos y el CSV los incluye todos.`);
  }
  return parts.join(" ");
}

export async function StopsTab({ filters = EMPTY_FILTERS, search = "" }: { filters?: NetworkFilters; search?: string } = {}) {
  const [{ total, matched, stops }, meta] = await Promise.all([
    listStopsForAnalysis(filters, search),
    getNetworkPublicationMeta(VIEW_PERMISSIONS.networkStops),
  ]);
  if (total === 0) return <NoData filtered={hasActiveFilters(filters)} clearHref="/network/stops" />;
  return (
    <>
      {meta ? (
        <PublicationMetaBar
          publishedAt={meta.publishedAt}
          isStale={meta.isStale}
          scope={describeStopScope(filters, search, total, matched, stops.length)}
          definitions={STOP_DEFINITIONS}
          exportHref={buildExportUrl("stops", filters, { q: search })}
          exportLabel="Exportar paraderos CSV"
        />
      ) : null}
      <StopsAnalysis stops={stops} search={search} filters={filters} />
    </>
  );
}

export async function RoutesTab({ filters = EMPTY_FILTERS }: { filters?: NetworkFilters } = {}) {
  const [allRoutes, meta] = await Promise.all([
    listNetworkRoutes(VIEW_PERMISSIONS.networkRoutes, filters),
    getNetworkPublicationMeta(VIEW_PERMISSIONS.networkRoutes),
  ]);
  const routes = allRoutes.filter((route) => route.listed);
  if (routes.length === 0) return <NoData filtered={hasActiveFilters(filters)} clearHref="/network/routes" />;
  return (
    <>
      {meta ? (
        <PublicationMetaBar
          publishedAt={meta.publishedAt}
          isStale={meta.isStale}
          scope={describeTabScope(filters, "recorridos", routes.length)}
          definitions={ROUTE_DEFINITIONS}
          exportHref={buildExportUrl("routes", filters)}
          exportLabel="Exportar recorridos CSV"
        />
      ) : null}
      <RoutesAnalysis routes={routes.map(({ code, operator, color, meters, stops }) => ({ code, operator, color, meters, stops }))} filters={filters} canOpenRoutes={await can(VIEW_PERMISSIONS.routes)} />
    </>
  );
}

export async function OperatorsTab({ filters = EMPTY_FILTERS }: { filters?: NetworkFilters } = {}) {
  const [operators, meta] = await Promise.all([
    listOperatorsForAnalysis(filters),
    getNetworkPublicationMeta(VIEW_PERMISSIONS.networkOperators),
  ]);
  if (operators.length === 0) return <NoData filtered={hasActiveFilters(filters)} clearHref="/network/operators" />;
  return (
    <>
      {meta ? (
        <PublicationMetaBar
          publishedAt={meta.publishedAt}
          isStale={meta.isStale}
          scope={describeTabScope(filters, "operadores", operators.length)}
          definitions={OPERATOR_DEFINITIONS}
          exportHref={buildExportUrl("operators", filters)}
          exportLabel="Exportar operadores CSV"
        />
      ) : null}
      <OperatorsAnalysis operators={operators} />
    </>
  );
}

export async function TimesTab({ filters = EMPTY_FILTERS }: { filters?: NetworkFilters } = {}) {
  const [schedules, meta] = await Promise.all([
    listScheduleWindows(filters),
    getNetworkPublicationMeta(VIEW_PERMISSIONS.networkTimes),
  ]);
  if (schedules.length === 0) return <NoData filtered={hasActiveFilters(filters)} clearHref="/network/times" />;
  return (
    <>
      {meta ? (
        <PublicationMetaBar
          publishedAt={meta.publishedAt}
          isStale={meta.isStale}
          scope={describeTabScope(filters, "ventanas horarias", schedules.length)}
          definitions={TIME_DEFINITIONS}
        />
      ) : null}
      <TimesAnalysis schedules={schedules} />
    </>
  );
}

export function TabSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      <p role="status" className="sr-only">Cargando análisis de la red…</p>
      <Skeleton className="h-14 rounded-2xl" />
      <Skeleton className="h-96 rounded-2xl" />
    </div>
  );
}
