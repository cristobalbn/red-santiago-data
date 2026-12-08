"use client";

import { Download } from "lucide-react";
import { useMemo, useState } from "react";

import { EChart, type EChartOption } from "@/components/charts/echart";
import { categoryAxis, chartAnimation, chartTooltip, valueAxis } from "@/components/charts/theme";
import { useChartTheme } from "@/components/charts/use-chart-theme";
import { Pagination } from "@/components/dashboard/pagination";
import { Panel } from "@/components/dashboard/panel";
import { MaybeLink } from "@/components/maybe-link";
import { buttonVariants } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatNumber } from "@/lib/format";

import { routeZone } from "../../domain";
import { buildExportUrl, type NetworkFilters } from "../../filters";
import type { RouteListItem } from "../../server/queries";
import { RouteSign } from "../route-sign";

const PAGE_SIZE = 10;

type AnalysisRoute = Pick<RouteListItem, "code" | "operator" | "color" | "meters" | "stops">;

function ZoneChart({ routes }: { routes: { zone: string }[] }) {
  const t = useChartTheme();
  const option = useMemo<EChartOption>(() => {
    const zones = [...new Set(routes.map((r) => r.zone))].sort((a, b) => (a === "Troncal" ? -1 : b === "Troncal" ? 1 : a.localeCompare(b)));
    const count = zones.map((z) => routes.filter((r) => r.zone === z).length);
    return {
      ...chartAnimation,
      grid: { left: 40, right: 16, top: 16, bottom: 28 },
      tooltip: chartTooltip({ axisPointer: { type: "shadow" } }),
      xAxis: { ...categoryAxis(t), data: zones },
      yAxis: { ...valueAxis(t), minInterval: 1 },
      series: [
        { name: "Recorridos", type: "bar", barMaxWidth: 22, data: count, itemStyle: { color: t.ink, borderRadius: [4, 4, 0, 0] } },
      ],
    };
  }, [routes, t]);
  return <EChart option={option} className="h-96 w-full" ariaLabel="Recorridos por zona" />;
}

export function RoutesAnalysis({
  routes,
  filters = { operator: null, comuna: null },
  canOpenRoutes,
}: {
  routes: AnalysisRoute[];
  filters?: NetworkFilters;
  canOpenRoutes: boolean;
}) {
  const [zone, setZone] = useState("");
  const [page, setPage] = useState(0);

  const zonedRoutes = useMemo(() => routes.map((route) => ({ ...route, zone: routeZone(route.code) })), [routes]);
  const zones = [...new Set(zonedRoutes.map((r) => r.zone))].sort();
  const filtered = zone ? zonedRoutes.filter((r) => r.zone === zone) : zonedRoutes;
  const current = Math.min(page, Math.max(0, Math.ceil(filtered.length / PAGE_SIZE) - 1));
  const rows = filtered.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);

  return (
    <>
      <Panel id="zones" title="Recorridos por zona" description="Agrupación por el código del recorrido.">
        <ZoneChart routes={zonedRoutes} />
      </Panel>

      <Panel
        id="routes-table"
        flush
        title="Detalle por recorrido"
        actions={
          <a href={buildExportUrl("routes", filters)} download className={buttonVariants({ variant: "outline", size: "sm" })}>
            <Download aria-hidden /> CSV
          </a>
        }
      >
        <div className="flex flex-wrap items-center gap-2 border-b px-5 py-4">
          <label>
            <span className="sr-only">Zona</span>
            <NativeSelect value={zone} onChange={(e) => { setZone(e.target.value); setPage(0); }}>
              <option value="">Todas las zonas</option>
              {zones.map((z) => (
                <option key={z}>{z}</option>
              ))}
            </NativeSelect>
          </label>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Recorrido</TableHead>
              <TableHead>Empresa</TableHead>
              <TableHead className="text-right">Largo</TableHead>
              <TableHead className="text-right">Paraderos</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.code}>
                <TableCell>
                  <MaybeLink enabled={canOpenRoutes} href={`/routes/${encodeURIComponent(r.code)}`} className="inline-flex items-center gap-2 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/30">
                    <RouteSign code={r.code} color={r.color} size="sm" />
                    <span className="text-xs text-muted-foreground">{r.zone}</span>
                  </MaybeLink>
                </TableCell>
                <TableCell className="max-w-56 truncate text-muted-foreground">{r.operator ?? "—"}</TableCell>
                <TableCell className="text-right tabular-nums">{formatNumber(Math.round(r.meters / 100) / 10)} km</TableCell>
                <TableCell className="text-right tabular-nums">{formatNumber(r.stops)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pagination page={current} pageSize={PAGE_SIZE} total={filtered.length} onPageChange={setPage} className="border-t" />
      </Panel>
    </>
  );
}
