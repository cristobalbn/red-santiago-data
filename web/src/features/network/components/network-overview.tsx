import { BusFront, Building2, MapPin, Route, Ruler, Signpost } from "lucide-react";
import Link from "next/link";

import { Panel } from "@/components/dashboard/panel";
import { StatTile } from "@/components/dashboard/stat-tile";
import { EmptyState } from "@/components/empty-state";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatNumber } from "@/lib/format";

import { DIRECTION_LABEL, formatKm } from "../domain";
import { buildExportUrl, hasActiveFilters, type NetworkFilters } from "../filters";
import { MaybeLink } from "@/components/maybe-link";
import { VIEW_PERMISSIONS } from "@/server/auth/permissions";
import { can } from "@/server/auth/session";

import { getNetworkOverview } from "../server/queries";
import { ComunaChart, LengthHistogram, OperatorChart, ServiceHoursChart } from "./network-charts";
import { NetworkMap } from "./network-map";
import { type IndicatorDefinition, PublicationMetaBar } from "./publication-meta";
import { RouteSign } from "./route-sign";

const EMPTY_FILTERS: NetworkFilters = { operator: null, comuna: null };

const OVERVIEW_DEFINITIONS: readonly IndicatorDefinition[] = [
  {
    term: "Recorridos listados",
    description: "Cantidad de recorridos vigentes publicados por red.cl dentro del alcance actual (excluye dados de baja).",
  },
  {
    term: "Paraderos",
    description: "Paraderos únicos en la publicación que cumplen los filtros; muestra «—» si el archivo de paraderos no está confirmado.",
  },
  {
    term: "Trazado total",
    description: "Suma del largo en kilómetros de todos los sentidos (ida y regreso) de los recorridos incluidos.",
  },
  {
    term: "Comunas",
    description: "Comunas distintas con al menos un paradero en el alcance; muestra «—» si faltan datos de paraderos.",
  },
  {
    term: "Operadores",
    description: "Empresas operadoras distintas presentes en los recorridos del alcance actual.",
  },
  {
    term: "Paraderos por sentido",
    description: "Promedio de paraderos por sentido publicado (ida o regreso); muestra «—» cuando no hay sentidos.",
  },
];

function describeScope(overview: NonNullable<Awaited<ReturnType<typeof getNetworkOverview>>>): string {
  const { filters, scope, totals } = overview;
  const parts: string[] = [];
  if (filters.operator) parts.push(`operador «${filters.operator}»`);
  if (filters.comuna) parts.push(`comuna «${filters.comuna}»`);
  if (parts.length > 0) {
    return `Alcance filtrado (${parts.join(" · ")}): ${formatNumber(totals.routes)} de ${formatNumber(scope.totalListedRoutes)} recorridos listados.`;
  }
  const stopsPart = scope.totalStops === null ? "paraderos no disponibles" : `${formatNumber(scope.totalStops)} paraderos`;
  return `Alcance: toda la red publicada (${formatNumber(scope.totalListedRoutes)} recorridos listados, ${stopsPart}).`;
}

export async function NetworkOverview({ filters = EMPTY_FILTERS }: { filters?: NetworkFilters } = {}) {
  const [overview, canOpenRoutes] = await Promise.all([getNetworkOverview(filters), can(VIEW_PERMISSIONS.routes)]);
  if (!overview) {
    return (
      <EmptyState
        icon={Route}
        title="Datos de la red no disponibles"
        description="No hay una publicación confirmada de recorridos para mostrar."
      />
    );
  }

  const { publishedAt, totals, stopPoints, scope } = overview;
  const maxStopRoutes = overview.topStops[0]?.routes ?? 1;
  const filtering = hasActiveFilters(overview.filters);
  const noMatches = filtering && totals.routes === 0 && totals.retired === 0;

  if (noMatches) {
    return (
      <>
        <PublicationMetaBar
          publishedAt={publishedAt}
          isStale={overview.isStale}
          scope={describeScope(overview)}
          definitions={OVERVIEW_DEFINITIONS}
        />
        <EmptyState
          icon={Route}
          title="Ningún recorrido coincide con los filtros"
          description="Prueba quitando el operador o la comuna seleccionados para volver a ver la red publicada."
          action={
            <Link href="/network" className={buttonVariants({ variant: "outline", size: "sm" })}>
              Limpiar filtros
            </Link>
          }
        />
      </>
    );
  }

  return (
    <>
      <PublicationMetaBar
        publishedAt={publishedAt}
        isStale={overview.isStale}
        scope={describeScope(overview)}
        exportHref={buildExportUrl("overview", overview.filters)}
        definitions={OVERVIEW_DEFINITIONS}
      />
      <dl aria-label="La red en cifras" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
        <StatTile surface="board" icon={Route} label="Recorridos listados" value={formatNumber(totals.routes)} hint={totals.retired ? `${formatNumber(totals.retired)} dados de baja en esta versión` : `${formatNumber(totals.operators)} empresas operadoras`} />
        <StatTile icon={MapPin} label="Paraderos" value={totals.stops === null ? "—" : formatNumber(totals.stops)} hint={totals.stops === null ? "Datos no disponibles" : filtering ? "Únicos en el alcance filtrado" : "Únicos en la red publicada"} />
        <StatTile icon={Ruler} label="Trazado total" value={formatKm(totals.meters)} hint="Suma de ida y regreso" />
        <StatTile icon={Building2} label="Comunas" value={totals.comunas === null ? "—" : formatNumber(totals.comunas)} hint={totals.comunas === null ? "Datos no disponibles" : "Con al menos un paradero"} />
        <StatTile icon={BusFront} label="Operadores" value={formatNumber(totals.operators)} hint="Empresas en esta publicación" />
        <StatTile
          icon={Signpost}
          label="Paraderos por sentido"
          value={totals.avgStops?.toLocaleString("es-CL", { maximumFractionDigits: 0 }) ?? "—"}
          hint="Promedio por ida o regreso"
        />
      </dl>

      <section aria-labelledby="network-map-title" className="overflow-hidden rounded-2xl border border-board-line bg-board text-board-foreground shadow-raised">
        <header className="flex flex-wrap items-end justify-between gap-3 px-5 pt-5 pb-4">
          <div className="space-y-1">
            <h2 id="network-map-title" className="text-base font-semibold tracking-tight">
              Intensidad de servicio
            </h2>
            <p className="max-w-[70ch] text-sm text-board-muted">
              Cada paradero pesa según cuántos recorridos pasan por él. Acerca el mapa para ver los paraderos y haz clic en uno para ver sus recorridos.
            </p>
          </div>
        </header>
        {stopPoints?.length ? (
          <NetworkMap
            key={`${overview.filters.operator ?? ""}|${overview.filters.comuna ?? ""}`}
            points={stopPoints}
            canOpenRoutes={canOpenRoutes}
          />
        ) : (
          <p className="px-5 pb-5 text-sm text-board-muted">
            {stopPoints === null
              ? "Paraderos no disponibles para esta publicación."
              : filtering
                ? "No hay paraderos publicados para los filtros seleccionados."
                : "No hay paraderos en esta publicación."}
          </p>
        )}
      </section>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Panel id="service-hours" title="Recorridos en servicio por hora" description="Tipos de día con horarios publicados.">
          {Object.keys(overview.serviceByHour).length ? <ServiceHoursChart byHour={overview.serviceByHour} /> : (
            <p className="text-sm text-muted-foreground">
              {!scope.hasSchedulesData
                ? "Horarios no disponibles para esta publicación."
                : "No hay horarios publicados para los filtros seleccionados."}
            </p>
          )}
        </Panel>
        <Panel id="length" title="Largo de los recorridos" description="Distribución del largo de cada sentido, en kilómetros.">
          {overview.lengthBins.length ? (
            <LengthHistogram bins={overview.lengthBins} />
          ) : (
            <p className="text-sm text-muted-foreground">No hay trazados con largo publicado para esta selección.</p>
          )}
        </Panel>
      </div>

      <div className="grid gap-3 xl:grid-cols-2">
        <Panel id="operators" title="Empresas operadoras" description="Cada barra usa el color con que la empresa identifica sus buses.">
          {overview.operators.length > 0 ? (
            <OperatorChart operators={overview.operators} />
          ) : (
            <p className="text-sm text-muted-foreground">No hay operadores en esta selección.</p>
          )}
        </Panel>
        {overview.comunas.length > 0 ? (
          <Panel id="comunas" title="Cobertura por comuna" description="Paraderos en cada comuna y recorridos que pasan por ella.">
            <ComunaChart comunas={overview.comunas} />
          </Panel>
        ) : null}
      </div>

      <div className="grid gap-3 xl:grid-cols-2">
        {overview.topStops.length > 0 ? <Panel id="top-stops" flush title="Paraderos con más recorridos" description="Los grandes puntos de transbordo de la red.">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Paradero</TableHead>
                <TableHead>Comuna</TableHead>
                <TableHead className="w-2/5">Recorridos</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {overview.topStops.map((stop) => (
                <TableRow key={stop.code}>
                  <TableCell className="whitespace-normal">
                    <div className="font-medium">{stop.name ?? stop.code}</div>
                    <div className="font-mono text-xs text-muted-foreground">{stop.code}</div>
                  </TableCell>
                  <TableCell className="text-muted-foreground">{stop.comuna ?? "—"}</TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2.5">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                        <div className="h-full rounded-full bg-foreground" style={{ width: `${(stop.routes / maxStopRoutes) * 100}%` }} />
                      </div>
                      <span className="w-6 text-right font-medium tabular-nums">{stop.routes}</span>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Panel> : null}
        <Panel id="longest" flush title="Los recorridos más largos" description="Por sentido, medidos sobre su trazado.">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Recorrido</TableHead>
                <TableHead>Hacia</TableHead>
                <TableHead className="text-right">Largo</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {overview.longest.map((route) => (
                <TableRow key={`${route.code}-${route.direction}`} className="group/row">
                  <TableCell>
                    <MaybeLink enabled={canOpenRoutes} href={`/routes/${encodeURIComponent(route.code)}`} className="inline-flex items-center gap-2.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/30">
                      <RouteSign code={route.code} color={route.color} size="sm" />
                      <span className="text-xs text-muted-foreground">{DIRECTION_LABEL[route.direction] ?? route.direction}</span>
                    </MaybeLink>
                  </TableCell>
                  <TableCell className="whitespace-normal">{route.destination ?? "—"}</TableCell>
                  <TableCell className="text-right font-medium tabular-nums">{formatKm(route.meters)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Panel>
      </div>
    </>
  );
}

export function NetworkOverviewSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      <p role="status" className="sr-only">Cargando resumen de la red…</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-36 rounded-2xl" />
        ))}
      </div>
      <Skeleton className="h-[36rem] rounded-2xl" />
    </div>
  );
}
