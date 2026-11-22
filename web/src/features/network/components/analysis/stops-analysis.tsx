"use client";

import { Accessibility, Clock, Download, Search, Ticket, Umbrella } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";

import { EChart, type EChartOption } from "@/components/charts/echart";
import { HeatmapChart } from "@/components/charts/heatmap-chart";
import { categoryAxis, chartAnimation, chartTooltip, escapeHtml, valueAxis } from "@/components/charts/theme";
import { useChartTheme } from "@/components/charts/use-chart-theme";
import { Pagination } from "@/components/dashboard/pagination";
import { Panel } from "@/components/dashboard/panel";
import { Segmented } from "@/components/dashboard/segmented";
import { SourceBadge } from "@/components/dashboard/source-badge";
import { StatTile } from "@/components/dashboard/stat-tile";
import { StatusPill } from "@/components/dashboard/status-pill";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { downloadCsv } from "@/lib/csv-export";
import { formatNumber } from "@/lib/format";

import { type StopMetrics, WEEKDAYS } from "../../demo";

const KIND_ORDER = ["Intermodal", "Con refugio", "Con tótem", "Simple"] as const;
const SORTS = [
  { id: "boardings", label: "Validaciones" },
  { id: "routes", label: "Recorridos" },
  { id: "wait", label: "Espera" },
] as const;
const PAGE_SIZE = 12;

function TopStopsChart({ stops }: { stops: StopMetrics[] }) {
  const t = useChartTheme();
  const option = useMemo<EChartOption>(() => {
    const top = [...stops].sort((a, b) => b.boardings - a.boardings).slice(0, 12).reverse();
    return {
      ...chartAnimation,
      grid: { left: 8, right: 52, top: 4, bottom: 4, containLabel: true },
      tooltip: chartTooltip({
        axisPointer: { type: "shadow" },
        formatter: (p: { dataIndex: number }[]) => {
          const s = top[p[0].dataIndex];
          return `<b>${escapeHtml(s.name ?? s.code)}</b><br/>${escapeHtml(s.comuna ?? "")} · ${s.routes} recorridos<br/>${s.boardings.toLocaleString("es-CL")} validaciones/día`;
        },
      }),
      xAxis: { ...valueAxis(t), axisLabel: { show: false }, splitLine: { show: false } },
      yAxis: {
        ...categoryAxis(t),
        data: top.map((s) => (s.name ?? s.code).replace(/^Parada \d+ - /, "")),
        axisLine: { show: false },
        axisLabel: { color: t.axis, fontSize: 11, width: 170, overflow: "truncate" },
      },
      series: [
        {
          type: "bar",
          barMaxWidth: 14,
          data: top.map((s, i) => ({ value: s.boardings, itemStyle: { color: i === top.length - 1 ? t.signal : t.ink, borderRadius: [0, 4, 4, 0] } })),
          label: { show: true, position: "right", color: t.axis, fontSize: 11, formatter: (p: { value: number }) => p.value.toLocaleString("es-CL") },
        },
      ],
    };
  }, [stops, t]);
  return <EChart option={option} className="h-96 w-full" ariaLabel="Paraderos con más validaciones diarias" />;
}

function KindDonut({ stops }: { stops: StopMetrics[] }) {
  const t = useChartTheme();
  const option = useMemo<EChartOption>(() => {
    const counts = KIND_ORDER.map((kind) => ({ name: kind, value: stops.filter((s) => s.kind === kind).length }));
    const colors = [t.signal, t.ink, t.graphite, t.muted];
    return {
      ...chartAnimation,
      tooltip: chartTooltip({ trigger: "item", formatter: "{b}: {c} paraderos ({d} %)" }),
      legend: { bottom: 0, left: "center", icon: "circle", itemWidth: 8, itemHeight: 8, textStyle: { color: t.axis, fontSize: 12 } },
      series: [
        {
          type: "pie",
          radius: ["52%", "78%"],
          center: ["50%", "44%"],
          padAngle: 2,
          itemStyle: { borderRadius: 6, borderColor: t.surface, borderWidth: 2 },
          label: { show: true, position: "center", formatter: () => `${stops.length}\nparaderos`, color: t.ink, fontSize: 18, fontWeight: 600, lineHeight: 22 },
          labelLine: { show: false },
          emphasis: { scaleSize: 6, label: { show: true } },
          data: counts.map((c, i) => ({ ...c, itemStyle: { color: colors[i] } })),
        },
      ],
    };
  }, [stops, t]);
  return <EChart option={option} className="h-96 w-full" ariaLabel="Paraderos por tipo" />;
}

export function StopsAnalysis({ stops, weekly }: { stops: StopMetrics[]; weekly: { hours: number[]; values: [number, number, number][] } }) {
  const [query, setQuery] = useState("");
  const [comuna, setComuna] = useState("");
  const [kind, setKind] = useState("");
  const [sort, setSort] = useState<(typeof SORTS)[number]["id"]>("boardings");
  const [page, setPage] = useState(0);
  const deferred = useDeferredValue(query);

  const comunas = useMemo(() => [...new Set(stops.map((s) => s.comuna).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b, "es")), [stops]);
  const filtered = useMemo(() => {
    const q = deferred.trim().toLowerCase();
    const rows = stops.filter(
      (s) =>
        (!comuna || s.comuna === comuna) &&
        (!kind || s.kind === kind) &&
        (!q || `${s.name} ${s.code}`.toLowerCase().includes(q)),
    );
    const key = (s: StopMetrics) => (sort === "boardings" ? -s.boardings : sort === "routes" ? -s.routes : s.waitMinutes);
    return rows.toSorted((a, b) => key(a) - key(b));
  }, [stops, deferred, comuna, kind, sort]);
  const current = Math.min(page, Math.max(0, Math.ceil(filtered.length / PAGE_SIZE) - 1));
  const rows = filtered.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);
  const maxBoardings = Math.max(...stops.map((s) => s.boardings));

  const totals = useMemo(() => {
    const boardings = stops.reduce((t, s) => t + s.boardings, 0);
    return {
      boardings,
      wait: stops.reduce((t, s) => t + s.waitMinutes * s.boardings, 0) / (boardings || 1),
      shelter: stops.filter((s) => s.shelter).length / (stops.length || 1),
      accessible: stops.filter((s) => s.accessible).length / (stops.length || 1),
    };
  }, [stops]);
  const pct = (v: number) => `${Math.round(v * 100)} %`;
  const resetPage = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(0);
  };

  return (
    <>
      <dl aria-label="Paraderos en cifras" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile surface="board" icon={Ticket} label="Validaciones diarias" value={formatNumber(totals.boardings)} hint={`En los ${stops.length} paraderos más servidos · simulado`} />
        <StatTile icon={Clock} label="Espera promedio" value={`${totals.wait.toFixed(1).replace(".", ",")} min`} hint="Ponderada por validaciones · simulado" />
        <StatTile icon={Umbrella} label="Con refugio" value={pct(totals.shelter)} hint="Del total analizado · simulado" />
        <StatTile icon={Accessibility} label="Accesibles" value={pct(totals.accessible)} hint="Acceso universal · simulado" />
      </dl>

      <Panel id="weekly" title="Afluencia por día y hora" description="Validaciones en toda la red; la punta de la mañana concentra la demanda." actions={<SourceBadge source="simulated" />}>
        <HeatmapChart
          xLabels={weekly.hours.map((h) => `${String(h).padStart(2, "0")}:00`)}
          yLabels={[...WEEKDAYS]}
          values={weekly.values}
          unit="validaciones"
          ariaLabel="Validaciones por día de la semana y hora"
        />
      </Panel>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Panel id="top-boardings" title="Paraderos con más validaciones" description="Nombres y comunas reales; validaciones simuladas." actions={<SourceBadge source="simulated" />}>
          <TopStopsChart stops={stops} />
        </Panel>
        <Panel id="kinds" title="Infraestructura" description="Tipo de paradero entre los analizados." actions={<SourceBadge source="simulated" />}>
          <KindDonut stops={stops} />
        </Panel>
      </div>

      <Panel
        id="stops-table"
        flush
        title="Detalle por paradero"
        description="Los recorridos que pasan son reales; el resto de las columnas es simulado."
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                downloadCsv(
                  "paraderos",
                  ["Código", "Paradero", "Comuna", "Recorridos", "Validaciones/día (simulado)", "Espera min (simulado)", "Tipo (simulado)"],
                  filtered.map((s) => [s.code, s.name, s.comuna, s.routes, s.boardings, s.waitMinutes, s.kind]),
                )
              }
            >
              <Download aria-hidden /> CSV
            </Button>
            <SourceBadge source="simulated" />
          </>
        }
      >
        <div className="flex flex-col gap-3 border-b px-5 py-4 lg:flex-row lg:items-center">
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">Buscar paradero</span>
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input type="search" value={query} onChange={(e) => resetPage(setQuery)(e.target.value)} placeholder="Nombre o código" className="pl-9" />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <label>
              <span className="sr-only">Comuna</span>
              <NativeSelect value={comuna} onChange={(e) => resetPage(setComuna)(e.target.value)}>
                <option value="">Todas las comunas</option>
                {comunas.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </NativeSelect>
            </label>
            <label>
              <span className="sr-only">Tipo de paradero</span>
              <NativeSelect value={kind} onChange={(e) => resetPage(setKind)(e.target.value)}>
                <option value="">Todos los tipos</option>
                {KIND_ORDER.map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </NativeSelect>
            </label>
            <Segmented label="Ordenar por" options={SORTS} value={sort} onChange={resetPage(setSort)} />
          </div>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Paradero</TableHead>
              <TableHead>Comuna</TableHead>
              <TableHead className="text-right">Recorridos</TableHead>
              <TableHead className="w-1/4">Validaciones/día</TableHead>
              <TableHead className="text-right">Espera</TableHead>
              <TableHead>Tipo</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((s) => (
              <TableRow key={s.code}>
                <TableCell className="max-w-72 whitespace-normal">
                  <div className="font-medium">{s.name ?? s.code}</div>
                  <div className="font-mono text-xs text-muted-foreground">{s.code}</div>
                </TableCell>
                <TableCell className="text-muted-foreground">{s.comuna ?? "—"}</TableCell>
                <TableCell className="text-right font-medium tabular-nums">{s.routes}</TableCell>
                <TableCell>
                  <div className="flex items-center gap-2.5">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-foreground motion-safe:transition-[width] motion-safe:duration-500" style={{ width: `${(s.boardings / maxBoardings) * 100}%` }} />
                    </div>
                    <span className="w-14 text-right tabular-nums">{formatNumber(s.boardings)}</span>
                  </div>
                </TableCell>
                <TableCell className="text-right tabular-nums">{s.waitMinutes.toFixed(1).replace(".", ",")} min</TableCell>
                <TableCell>
                  <StatusPill tone={s.kind === "Simple" ? "neutral" : "positive"}>{s.kind}</StatusPill>
                </TableCell>
              </TableRow>
            ))}
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="py-10 text-center text-muted-foreground">
                  Ningún paradero coincide con los filtros.
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
        <Pagination page={current} pageSize={PAGE_SIZE} total={filtered.length} onPageChange={setPage} className="border-t" />
      </Panel>
    </>
  );
}
