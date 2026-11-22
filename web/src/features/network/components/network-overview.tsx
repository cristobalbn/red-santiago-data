import { BusFront, Building2, MapPin, Route, Ruler, Signpost } from "lucide-react";
import Link from "next/link";

import { Panel } from "@/components/dashboard/panel";
import { StatTile } from "@/components/dashboard/stat-tile";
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
        title="Aún no hay datos de la red"
        description="La red aparecerá cuando el pipeline diario publique su primera versión."
      />
    );
  }

  const { totals } = overview;
  const maxStopRoutes = overview.topStops[0]?.routes ?? 1;

  return (
    <>
      <dl aria-label="La red en cifras" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
        <StatTile surface="board" icon={Route} label="Recorridos vigentes" value={formatNumber(totals.routes)} hint={totals.retired ? `${formatNumber(totals.retired)} dados de baja por red.cl` : `${formatNumber(totals.operators)} empresas operadoras`} />
        <StatTile icon={MapPin} label="Paraderos" value={formatNumber(totals.stops)} hint="Únicos en la red vigente" />
        <StatTile icon={Ruler} label="Trazado total" value={formatKm(totals.meters)} hint="Suma de ida y regreso" />
        <StatTile icon={Building2} label="Comunas" value={formatNumber(totals.comunas)} hint="Con al menos un paradero" />
        <StatTile icon={BusFront} label="Operadores" value={formatNumber(totals.operators)} hint="Empresas con recorridos vigentes" />
        <StatTile
          icon={Signpost}
          label="Paraderos por sentido"
          value={totals.avgStops.toLocaleString("es-CL", { maximumFractionDigits: 0 })}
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
          {overview.syncedAt ? (
            <p className="text-xs text-board-muted">Publicado por el pipeline el {formatDateTime(overview.syncedAt)}</p>
          ) : null}
        </header>
        <NetworkMap points={overview.stopPoints} />
      </section>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Panel id="service-hours" title="Recorridos en servicio por hora" description="Según el horario publicado de cada sentido. Compara los tipos de día.">
          <ServiceHoursChart byHour={overview.serviceByHour} />
        </Panel>
        <Panel id="length" title="Largo de los recorridos" description="Distribución del largo de cada sentido, en kilómetros.">
          <LengthHistogram bins={overview.lengthBins} />
        </Panel>
      </div>

      <div className="grid gap-3 xl:grid-cols-2">
        <Panel id="operators" title="Empresas operadoras" description="Cada barra usa el color con que la empresa identifica sus buses.">
          <OperatorChart operators={overview.operators} />
        </Panel>
        <Panel id="comunas" title="Cobertura por comuna" description="Paraderos en cada comuna y recorridos que pasan por ella.">
          <ComunaChart comunas={overview.comunas} />
        </Panel>
      </div>

      <div className="grid gap-3 xl:grid-cols-2">
        <Panel id="top-stops" flush title="Paraderos con más recorridos" description="Los grandes puntos de transbordo de la red.">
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
        </Panel>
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
