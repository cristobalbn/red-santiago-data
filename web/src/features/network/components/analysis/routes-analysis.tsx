"use client";

import { Download, Gauge, Timer, Users, Waves } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { EChart, type EChartOption } from "@/components/charts/echart";
import { categoryAxis, chartAnimation, chartLegend, chartTooltip, escapeHtml, valueAxis } from "@/components/charts/theme";
import { useChartTheme } from "@/components/charts/use-chart-theme";
import { Pagination } from "@/components/dashboard/pagination";
import { Panel } from "@/components/dashboard/panel";
import { Segmented } from "@/components/dashboard/segmented";
import { SourceBadge } from "@/components/dashboard/source-badge";
import { StatTile } from "@/components/dashboard/stat-tile";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { downloadCsv } from "@/lib/csv-export";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

import type { RouteMetrics } from "../../demo";
import { RouteSign } from "../route-sign";

const SORTS = [
  { id: "passengers", label: "Pasajeros" },
  { id: "occupancy", label: "Ocupación" },
  { id: "speed", label: "Velocidad" },
] as const;
const PAGE_SIZE = 10;
const km = (m: number) => Math.round(m / 100) / 10;

function LengthVsTime({ routes }: { routes: RouteMetrics[] }) {
  const t = useChartTheme();
  const router = useRouter();
  const option = useMemo<EChartOption>(() => {
    const maxPassengers = Math.max(...routes.map((r) => r.passengers));
    const groups = [
      { name: "Troncal", filter: (r: RouteMetrics) => r.zone === "Troncal", color: t.signal },
      { name: "Servicio local", filter: (r: RouteMetrics) => r.zone !== "Troncal", color: t.ink },
    ];
    return {
      ...chartAnimation,
      grid: { left: 48, right: 16, top: 36, bottom: 40 },
      legend: chartLegend(t),
      tooltip: chartTooltip({
        trigger: "item",
        formatter: (p: { data: { route: RouteMetrics } }) => {
          const r = p.data.route;
          return `<b>${escapeHtml(r.code)}</b> · ${escapeHtml(r.operator ?? "")}<br/>${km(r.meters)} km · ${r.travelMinutes} min · ${r.speedKmh} km/h<br/>${r.passengers.toLocaleString("es-CL")} pasajeros/día`;
        },
      }),
      xAxis: { ...valueAxis(t), name: "Largo (km)", nameLocation: "middle", nameGap: 26, splitLine: { show: false } },
      yAxis: { ...valueAxis(t), name: "Tiempo de viaje (min)", nameLocation: "middle", nameGap: 36 },
      series: groups.map((g) => ({
        name: g.name,
        type: "scatter",
        cursor: "pointer",
        itemStyle: { color: g.color, opacity: 0.72, borderColor: t.surface, borderWidth: 1 },
        emphasis: { itemStyle: { opacity: 1, borderColor: t.ink, borderWidth: 1.5 } },
        symbolSize: (_: unknown, p: { data: { route: RouteMetrics } }) => 6 + (p.data.route.passengers / maxPassengers) * 18,
        data: routes.filter(g.filter).map((r) => ({ value: [km(r.meters), r.travelMinutes], route: r })),
      })),
    };
  }, [routes, t]);

  return (
    <EChart
      option={option}
      className="h-96 w-full"
      ariaLabel="Largo versus tiempo de viaje por recorrido"
      onSelectItem={(data) => {
        const route = (data as { route?: RouteMetrics })?.route;
        if (route) router.push(`/routes/${encodeURIComponent(route.code)}`);
      }}
    />
  );
}

function ZoneChart({ routes }: { routes: RouteMetrics[] }) {
  const t = useChartTheme();
  const option = useMemo<EChartOption>(() => {
    const zones = [...new Set(routes.map((r) => r.zone))].sort((a, b) => (a === "Troncal" ? -1 : b === "Troncal" ? 1 : a.localeCompare(b)));
    const count = zones.map((z) => routes.filter((r) => r.zone === z).length);
    const passengers = zones.map((z) => routes.filter((r) => r.zone === z).reduce((s, r) => s + r.passengers, 0));
    return {
      ...chartAnimation,
      grid: { left: 40, right: 56, top: 36, bottom: 28 },
      legend: chartLegend(t),
      tooltip: chartTooltip({ axisPointer: { type: "shadow" } }),
      xAxis: { ...categoryAxis(t), data: zones },
      yAxis: [
        { ...valueAxis(t), name: "recorridos", minInterval: 1 },
        { ...valueAxis(t), name: "pasajeros", splitLine: { show: false }, axisLabel: { color: t.axis, fontSize: 11, formatter: (v: number) => `${Math.round(v / 1000)} k` } },
      ],
      series: [
        { name: "Recorridos (real)", type: "bar", barMaxWidth: 22, data: count, itemStyle: { color: t.ink, borderRadius: [4, 4, 0, 0] } },
        { name: "Pasajeros/día (simulado)", type: "line", yAxisIndex: 1, data: passengers, symbol: "circle", symbolSize: 7, lineStyle: { color: t.signal, width: 2.25 }, itemStyle: { color: t.signal, borderColor: t.surface, borderWidth: 2 } },
      ],
    };
  }, [routes, t]);
  return <EChart option={option} className="h-96 w-full" ariaLabel="Recorridos y pasajeros por zona" />;
}

export function RoutesAnalysis({ routes }: { routes: RouteMetrics[] }) {
  const [operator, setOperator] = useState("");
  const [zone, setZone] = useState("");
  const [sort, setSort] = useState<(typeof SORTS)[number]["id"]>("passengers");
  const [page, setPage] = useState(0);

  const operators = useMemo(() => [...new Set(routes.map((r) => r.operator ?? "Sin operador"))].sort(), [routes]);
  const zones = useMemo(() => [...new Set(routes.map((r) => r.zone))].sort(), [routes]);
  const filtered = useMemo(() => {
    const rows = routes.filter((r) => (!operator || (r.operator ?? "Sin operador") === operator) && (!zone || r.zone === zone));
    const key = (r: RouteMetrics) => (sort === "passengers" ? r.passengers : sort === "occupancy" ? r.occupancy : r.speedKmh);
    return rows.toSorted((a, b) => key(b) - key(a));
  }, [routes, operator, zone, sort]);
  const current = Math.min(page, Math.max(0, Math.ceil(filtered.length / PAGE_SIZE) - 1));
  const rows = filtered.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);

  const totals = useMemo(() => {
    const n = routes.length || 1;
    return {
      speed: routes.reduce((s, r) => s + r.speedKmh, 0) / n,
      occupancy: routes.reduce((s, r) => s + r.occupancy, 0) / n,
      passengers: routes.reduce((s, r) => s + r.passengers, 0),
      regularity: routes.reduce((s, r) => s + r.regularity, 0) / n,
    };
  }, [routes]);
  const one = (v: number) => v.toFixed(1).replace(".", ",");

  return (
    <>
      <dl aria-label="Recorridos en cifras" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile surface="board" icon={Users} label="Pasajeros por día" value={formatNumber(totals.passengers)} hint={`${routes.length} recorridos · simulado`} />
        <StatTile icon={Gauge} label="Velocidad comercial" value={`${one(totals.speed)} km/h`} hint="Promedio de la red · simulado" />
        <StatTile icon={Waves} label="Ocupación media" value={`${Math.round(totals.occupancy)} %`} hint="En la hora punta · simulado" />
        <StatTile icon={Timer} label="Regularidad" value={`${one(totals.regularity)} %`} hint="Intervalos cumplidos · simulado" />
      </dl>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Panel
          id="length-time"
          title="Largo y tiempo de viaje"
          description="Cada punto es un recorrido (largo real); el tamaño indica pasajeros. Haz clic para abrirlo."
          actions={<SourceBadge source="simulated" />}
        >
          <LengthVsTime routes={routes} />
        </Panel>
        <Panel id="zones" title="Por zona" description="Troncales y servicios locales según el código del recorrido." actions={<SourceBadge source="simulated" />}>
          <ZoneChart routes={routes} />
        </Panel>
      </div>

      <Panel
        id="routes-ranking"
        flush
        title="Ranking de recorridos"
        description="Operador, largo y paraderos reales; demanda, ocupación y velocidad simuladas."
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                downloadCsv(
                  "ranking-recorridos",
                  ["Código", "Empresa", "Zona", "Largo (km)", "Paraderos", "Pasajeros/día (simulado)", "Ocupación % (simulado)", "Velocidad km/h (simulado)"],
                  filtered.map((r) => [r.code, r.operator, r.zone, km(r.meters), r.stops, r.passengers, r.occupancy, r.speedKmh]),
                )
              }
            >
              <Download aria-hidden /> CSV
            </Button>
            <SourceBadge source="simulated" />
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-2 border-b px-5 py-4">
          <label>
            <span className="sr-only">Empresa</span>
            <NativeSelect value={operator} onChange={(e) => { setOperator(e.target.value); setPage(0); }}>
              <option value="">Todas las empresas</option>
              {operators.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </NativeSelect>
          </label>
          <label>
            <span className="sr-only">Zona</span>
            <NativeSelect value={zone} onChange={(e) => { setZone(e.target.value); setPage(0); }}>
              <option value="">Todas las zonas</option>
              {zones.map((z) => (
                <option key={z}>{z}</option>
              ))}
            </NativeSelect>
          </label>
          <Segmented label="Ordenar por" options={SORTS} value={sort} onChange={(v) => { setSort(v); setPage(0); }} className="ml-auto" />
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-12">#</TableHead>
              <TableHead>Recorrido</TableHead>
              <TableHead>Empresa</TableHead>
              <TableHead className="text-right">Largo</TableHead>
              <TableHead className="text-right">Pasajeros/día</TableHead>
              <TableHead className="w-1/5">Ocupación</TableHead>
              <TableHead className="text-right">Velocidad</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r, i) => (
              <TableRow key={r.code}>
                <TableCell className="text-muted-foreground tabular-nums">{current * PAGE_SIZE + i + 1}</TableCell>
                <TableCell>
                  <Link href={`/routes/${encodeURIComponent(r.code)}`} className="inline-flex items-center gap-2 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/30">
                    <RouteSign code={r.code} color={r.color} size="sm" />
                    <span className="text-xs text-muted-foreground">{r.zone}</span>
                  </Link>
                </TableCell>
                <TableCell className="max-w-56 truncate text-muted-foreground">{r.operator ?? "—"}</TableCell>
                <TableCell className="text-right tabular-nums">{one(km(r.meters))} km</TableCell>
                <TableCell className="text-right font-medium tabular-nums">{formatNumber(r.passengers)}</TableCell>
                <TableCell>
                  <div className="flex items-center gap-2.5">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                      <div className={cn("h-full rounded-full", r.occupancy >= 85 ? "bg-identity-accent" : "bg-foreground")} style={{ width: `${r.occupancy}%` }} />
                    </div>
                    <span className="w-9 text-right tabular-nums">{r.occupancy} %</span>
                  </div>
                </TableCell>
                <TableCell className="text-right tabular-nums">{one(r.speedKmh)} km/h</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pagination page={current} pageSize={PAGE_SIZE} total={filtered.length} onPageChange={setPage} className="border-t" />
      </Panel>
    </>
  );
}
