import { BusFront, Building2, MapPin, Route, Ruler, Signpost } from "lucide-react";
import Link from "next/link";

import { Panel } from "@/components/dashboard/panel";
import { StatTile } from "@/components/dashboard/stat-tile";
import { StatusPill } from "@/components/dashboard/status-pill";
import { EmptyState } from "@/components/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime, formatNumber } from "@/lib/format";

import { DIRECTION_LABEL, formatKm } from "../domain";
import { getNetworkOverview } from "../server/queries";
import { ComunaChart, LengthHistogram, OperatorChart, ServiceHoursChart } from "./network-charts";
import { NetworkMap } from "./network-map";
import { RouteSign } from "./route-sign";

export async function NetworkOverview() {
  const overview = await getNetworkOverview();
  if (!overview) {
    return (
      <EmptyState
        icon={Route}
        title="Datos de la red no disponibles"
        description="No hay una publicación confirmada de recorridos para mostrar."
      />
    );
  }

  const { publishedAt, totals, stopPoints } = overview;
  const maxStopRoutes = overview.topStops[0]?.routes ?? 1;

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
        <p>
          Datos de red.cl. Versión publicada el <time dateTime={publishedAt.toISOString()}>{formatDateTime(publishedAt)}</time>.
        </p>
        {overview.isStale ? <StatusPill tone="caution">Publicación desactualizada</StatusPill> : null}
      </div>
      <dl aria-label="La red en cifras" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
        <StatTile surface="board" icon={Route} label="Recorridos listados" value={formatNumber(totals.routes)} hint={totals.retired ? `${formatNumber(totals.retired)} dados de baja en esta versión` : `${formatNumber(totals.operators)} empresas operadoras`} />
        <StatTile icon={MapPin} label="Paraderos" value={totals.stops === null ? "—" : formatNumber(totals.stops)} hint={totals.stops === null ? "Datos no disponibles" : "Únicos en la red publicada"} />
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
        {stopPoints?.length ? <NetworkMap points={stopPoints} /> : (
          <p className="px-5 pb-5 text-sm text-board-muted">
            {stopPoints === null ? "Paraderos no disponibles para esta publicación." : "No hay paraderos en esta publicación."}
          </p>
        )}
      </section>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Panel id="service-hours" title="Recorridos en servicio por hora" description="Tipos de día con horarios publicados.">
          {Object.keys(overview.serviceByHour).length ? <ServiceHoursChart byHour={overview.serviceByHour} /> : (
            <p className="text-sm text-muted-foreground">Horarios no disponibles para esta publicación.</p>
          )}
        </Panel>
        <Panel id="length" title="Largo de los recorridos" description="Distribución del largo de cada sentido, en kilómetros.">
          <LengthHistogram bins={overview.lengthBins} />
        </Panel>
      </div>

      <div className="grid gap-3 xl:grid-cols-2">
        <Panel id="operators" title="Empresas operadoras" description="Cada barra usa el color con que la empresa identifica sus buses.">
          <OperatorChart operators={overview.operators} />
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
                    <Link href={`/routes/${encodeURIComponent(route.code)}`} className="inline-flex items-center gap-2.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/30">
                      <RouteSign code={route.code} color={route.color} size="sm" />
                      <span className="text-xs text-muted-foreground">{DIRECTION_LABEL[route.direction] ?? route.direction}</span>
                    </Link>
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
    <div aria-busy="true" className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-36 rounded-2xl" />
        ))}
      </div>
      <Skeleton className="h-[36rem] rounded-2xl" />
    </div>
  );
}
