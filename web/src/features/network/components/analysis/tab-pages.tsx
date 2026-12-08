import { Route } from "lucide-react";
import Link from "next/link";

import { EmptyState } from "@/components/empty-state";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { VIEW_PERMISSIONS } from "@/server/auth/permissions";
import { can } from "@/server/auth/session";

import { operatorMetrics, routeMetrics, routeZone, stopMetrics, weeklyBoardings } from "../../demo";
import { buildExportUrl, hasActiveFilters, type NetworkFilters } from "../../filters";
import {
  getNetworkPublicationMeta,
  listNetworkRoutes,
  listOperatorsForAnalysis,
  listScheduleWindows,
  listStopsForAnalysis,
} from "../../server/queries";
import { PublicationMetaBar } from "../publication-meta";
import { DemoNotice } from "./demo-notice";
import { OperatorsAnalysis } from "./operators-analysis";
import { RoutesAnalysis } from "./routes-analysis";
import { StopsAnalysis } from "./stops-analysis";
import { TimesAnalysis } from "./times-analysis";

const EMPTY_FILTERS: NetworkFilters = { operator: null, comuna: null };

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

export async function StopsTab({ filters = EMPTY_FILTERS }: { filters?: NetworkFilters } = {}) {
  const [stops, meta] = await Promise.all([
    listStopsForAnalysis(600, filters),
    getNetworkPublicationMeta(VIEW_PERMISSIONS.networkStops),
  ]);
  if (stops.length === 0) return <NoData filtered={hasActiveFilters(filters)} clearHref="/network/stops" />;
  return (
    <>
      {meta ? (
        <PublicationMetaBar
          publishedAt={meta.publishedAt}
          isStale={meta.isStale}
          scope={describeTabScope(filters, "paraderos", stops.length)}
          exportHref={buildExportUrl("stops", filters)}
          exportLabel="Exportar paraderos CSV"
        />
      ) : null}
      <DemoNotice real="Los paraderos, sus comunas y los recorridos que pasan por ellos" />
      <StopsAnalysis stops={stopMetrics(stops)} weekly={weeklyBoardings()} filters={filters} />
    </>
  );
}

export async function RoutesTab({ filters = EMPTY_FILTERS }: { filters?: NetworkFilters } = {}) {
  const [routes, meta] = await Promise.all([
    listNetworkRoutes(VIEW_PERMISSIONS.networkRoutes, filters),
    getNetworkPublicationMeta(VIEW_PERMISSIONS.networkRoutes),
  ]);
  if (routes.length === 0) return <NoData filtered={hasActiveFilters(filters)} clearHref="/network/routes" />;
  return (
    <>
      {meta ? (
        <PublicationMetaBar
          publishedAt={meta.publishedAt}
          isStale={meta.isStale}
          scope={describeTabScope(filters, "recorridos", routes.length)}
          exportHref={buildExportUrl("routes", filters)}
          exportLabel="Exportar recorridos CSV"
        />
      ) : null}
      <DemoNotice real="Los recorridos, sus empresas, largos y paraderos" />
      <RoutesAnalysis routes={routeMetrics(routes)} filters={filters} canOpenRoutes={await can(VIEW_PERMISSIONS.routes)} />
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
          exportHref={buildExportUrl("operators", filters)}
          exportLabel="Exportar operadores CSV"
        />
      ) : null}
      <DemoNotice real="Las empresas, sus colores, recorridos y kilómetros" />
      <OperatorsAnalysis operators={operatorMetrics(operators)} />
    </>
  );
}

export async function TimesTab({ filters = EMPTY_FILTERS }: { filters?: NetworkFilters } = {}) {
  const [schedules, routes, meta] = await Promise.all([
    listScheduleWindows(filters),
    listNetworkRoutes(VIEW_PERMISSIONS.networkTimes, filters),
    getNetworkPublicationMeta(VIEW_PERMISSIONS.networkTimes),
  ]);
  if (schedules.length === 0) return <NoData filtered={hasActiveFilters(filters)} clearHref="/network/times" />;
  const zones = [...new Set(routes.map((r) => routeZone(r.code)))].sort((a, b) =>
    a === "Troncal" ? -1 : b === "Troncal" ? 1 : a.localeCompare(b),
  );
  return (
    <>
      {meta ? (
        <PublicationMetaBar
          publishedAt={meta.publishedAt}
          isStale={meta.isStale}
          scope={describeTabScope(filters, "ventanas horarias", schedules.length)}
        />
      ) : null}
      <DemoNotice real="Los horarios de primera y última salida" />
      <TimesAnalysis schedules={schedules} zones={zones} />
    </>
  );
}

export function TabSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      <p role="status" className="sr-only">Cargando análisis de la red…</p>
      <Skeleton className="h-14 rounded-2xl" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-36 rounded-2xl" />
        ))}
      </div>
      <Skeleton className="h-96 rounded-2xl" />
    </div>
  );
}
