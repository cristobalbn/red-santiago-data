import { Panel } from "@/components/dashboard/panel";
import { StatusPill } from "@/components/dashboard/status-pill";
import { MaybeLink } from "@/components/maybe-link";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatNumber } from "@/lib/format";
import { VIEW_PERMISSIONS } from "@/server/auth/permissions";
import { can } from "@/server/auth/session";

import { hasActiveFilters, type NetworkFilters } from "../filters";
import { getNetworkTrends, type RouteChange } from "../server/queries";
import { RouteSign } from "./route-sign";

const monthLabel = new Intl.DateTimeFormat("es-CL", { month: "long", year: "numeric", timeZone: "UTC" });
const formatMonth = (month: string) => monthLabel.format(new Date(`${month}-01T00:00:00Z`));

function RouteLink({ change, canOpenRoutes }: { change: RouteChange; canOpenRoutes: boolean }) {
  return (
    <MaybeLink
      enabled={canOpenRoutes}
      prefetch={false}
      href={`/routes/${encodeURIComponent(change.code)}`}
      className="inline-flex items-center gap-2 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
    >
      <RouteSign code={change.code} color={change.color} size="sm" />
      {change.listed ? null : <span className="text-xs text-muted-foreground">Dado de baja</span>}
    </MaybeLink>
  );
}

function MonthRoutes({ events, canOpenRoutes }: { events: RouteChange[]; canOpenRoutes: boolean }) {
  const changed = events.filter(({ type }) => type === "changed");
  const first = events.filter(({ type }) => type === "new");
  return (
    <div className="flex flex-col gap-4 pt-3">
      {changed.length ? (
        <div className="space-y-2">
          <h3 className="text-sm font-medium">Cambios de versión</h3>
          <ul className="flex flex-col gap-2">
            {changed.map((change) => (
              <li key={`${change.code}-${change.date}`} className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <time dateTime={change.date} className="text-sm tabular-nums text-muted-foreground">{change.date}</time>
                <RouteLink change={change} canOpenRoutes={canOpenRoutes} />
                <span className="flex flex-wrap gap-1.5">
                  {change.what?.length ? (
                    change.what.map((label) => <StatusPill key={label} tone="caution">Cambió {label.toLowerCase()}</StatusPill>)
                  ) : (
                    <StatusPill tone="neutral">{change.what ? "Cambio menor" : "Detalle no disponible"}</StatusPill>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {first.length ? (
        <div className="space-y-2">
          <h3 className="text-sm font-medium">Primeras observaciones</h3>
          <ul className="flex flex-wrap gap-2">
            {first.map((change) => (
              <li key={`${change.code}-${change.date}`} title={`Observado el ${change.date}`}>
                <RouteLink change={change} canOpenRoutes={canOpenRoutes} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

export async function NetworkTrends({ filters = { operator: null, comuna: null } }: { filters?: NetworkFilters } = {}) {
  const [trends, canOpenRoutes] = await Promise.all([getNetworkTrends(filters), can(VIEW_PERMISSIONS.routes)]);
  const months = trends?.months ?? [];
  return (
    <Panel
      id="network-trends"
      title="Cambios observados por mes"
      description={
        <>
          Versiones de recorridos publicadas por red.cl, agrupadas por fecha de observación. Solo aparecen los meses con
          registros y una primera observación puede corresponder a un recorrido que ya existía.
          {hasActiveFilters(filters) ? " El filtro usa el operador y las comunas actuales de cada recorrido." : null}
        </>
      }
    >
      {months.length ? (
        <div className="flex flex-col gap-4">
          <Table aria-labelledby="network-trends">
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Mes</TableHead>
                <TableHead scope="col" className="whitespace-normal text-right">Primeras observaciones</TableHead>
                <TableHead scope="col" className="whitespace-normal text-right">Cambios de versión</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {months.map(({ month, first, changed }) => (
                <TableRow key={month}>
                  <TableCell className="whitespace-normal">{formatMonth(month)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatNumber(first)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatNumber(changed)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="flex flex-col gap-2">
            {months.map(({ month, events }, index) => (
              <details key={month} open={index === 0 && events.length <= 50} className="rounded-xl border px-4 py-2.5">
                <summary className="cursor-pointer text-sm font-medium">Recorridos de {formatMonth(month)}</summary>
                <MonthRoutes events={events} canOpenRoutes={canOpenRoutes} />
              </details>
            ))}
          </div>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          {!trends
            ? "Historial no disponible para esta publicación."
            : trends.recorded
              ? "No hay cambios observados para los filtros seleccionados."
              : "La publicación aún no registra versiones de recorridos."}
        </p>
      )}
    </Panel>
  );
}
