"use client";

import { Star } from "lucide-react";
import { useMemo, useState } from "react";

import { EChart, type EChartOption } from "@/components/charts/echart";
import { categoryAxis, chartAnimation, chartLegend, chartTooltip, valueAxis } from "@/components/charts/theme";
import { useChartTheme } from "@/components/charts/use-chart-theme";
import { Panel } from "@/components/dashboard/panel";
import { SourceBadge } from "@/components/dashboard/source-badge";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

import { MONTHS, type OperatorMetrics, QUALITY_DIMENSIONS } from "../../demo";

const shortName = (name: string) => name.replace(/\s+(S\.?A\.?|SpA|Ltda\.?)$/i, "").trim();
const one = (v: number) => v.toFixed(1).replace(".", ",");

/** Tiny inline trend line (SVG; no chart instance per card). */
function Sparkline({ values, color }: { values: number[]; color: string }) {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const points = values.map((v, i) => `${(i / (values.length - 1)) * 100},${28 - ((v - min) / (max - min || 1)) * 24}`).join(" ");
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="h-8 w-full" aria-hidden>
      <polyline points={points} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

/** Punctuality as a ring (conic gradient) around the percentage. */
function Ring({ value, color }: { value: number; color: string }) {
  return (
    <div
      className="grid size-14 shrink-0 place-items-center rounded-full"
      style={{ background: `conic-gradient(${color} ${value * 3.6}deg, var(--muted) 0deg)` }}
      role="img"
      aria-label={`Puntualidad ${one(value)} %`}
    >
      <div className="grid size-11 place-items-center rounded-full bg-card text-xs font-semibold tabular-nums">{Math.round(value)}%</div>
    </div>
  );
}

function OperatorCards({ operators }: { operators: OperatorMetrics[] }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
      {operators.map((o, i) => {
        const color = o.color ?? "var(--muted-foreground)";
        return (
          <li
            key={o.name}
            className="group/op relative flex flex-col gap-4 overflow-hidden rounded-2xl border bg-card p-5 shadow-surface transition-[box-shadow,transform] duration-(--duration-base) hover:-translate-y-0.5 hover:shadow-raised motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-1"
            style={{ animationDelay: `${i * 40}ms`, animationFillMode: "both" }}
          >
            <span aria-hidden className="absolute inset-x-0 top-0 h-1" style={{ background: color }} />
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="truncate font-semibold tracking-tight" title={o.name}>{shortName(o.name)}</h3>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {o.routes} recorridos · {formatNumber(Math.round(o.meters / 1000))} km
                </p>
              </div>
              <Ring value={o.punctuality} color={o.color ?? "#8a8a8a"} />
            </div>
            <dl className="grid grid-cols-3 gap-2 text-xs">
              <div>
                <dt className="text-muted-foreground">Flota</dt>
                <dd className="text-sm font-semibold tabular-nums">{formatNumber(o.fleet)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Satisfacción</dt>
                <dd className="flex items-center gap-1 text-sm font-semibold tabular-nums">
                  {one(o.satisfaction)} <Star className="size-3 fill-current text-caution" aria-hidden />
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Incidencias</dt>
                <dd className="text-sm font-semibold tabular-nums">{o.incidents}</dd>
              </div>
            </dl>
            <div>
              <p className="mb-1 text-[0.6875rem] text-muted-foreground">Puntualidad, últimos 12 meses</p>
              <Sparkline values={o.monthly} color={o.color ?? "#8a8a8a"} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function PunctualityTrend({ operators, selected }: { operators: OperatorMetrics[]; selected: string[] }) {
  const t = useChartTheme();
  const option = useMemo<EChartOption>(() => {
    const shown = operators.filter((o) => selected.includes(o.name));
    const fallback = [t.ink, t.signal, t.graphite, t.muted];
    return {
      ...chartAnimation,
      // The chips above the chart act as its legend.
      grid: { left: 40, right: 16, top: 12, bottom: 28 },
      tooltip: chartTooltip({ valueFormatter: (v: unknown) => `${Number(v).toFixed(1)} %` }),
      xAxis: { ...categoryAxis(t), boundaryGap: false, data: [...MONTHS] },
      yAxis: { ...valueAxis(t), min: (v: { min: number }) => Math.floor(v.min - 2), max: 100, axisLabel: { color: t.axis, fontSize: 11, formatter: "{value} %" } },
      series: shown.map((o, i) => {
        const color = o.color && shown.filter((x) => x.color === o.color).length === 1 ? o.color : fallback[i % fallback.length];
        return {
          name: shortName(o.name),
          type: "line",
          smooth: 0.3,
          symbol: "circle",
          symbolSize: 6,
          data: o.monthly,
          lineStyle: { width: 2.25, color },
          itemStyle: { color, borderColor: t.surface, borderWidth: 2 },
        };
      }),
    };
  }, [operators, selected, t]);
  return <EChart option={option} className="h-80 w-full" ariaLabel="Puntualidad mensual por empresa" />;
}

function QualityRadar({ a, b }: { a: OperatorMetrics | undefined; b: OperatorMetrics | undefined }) {
  const t = useChartTheme();
  const option = useMemo<EChartOption>(
    () => ({
      ...chartAnimation,
      legend: { ...chartLegend(t), left: "center" },
      tooltip: chartTooltip({ trigger: "item" }),
      radar: {
        center: ["50%", "56%"],
        radius: "66%",
        indicator: QUALITY_DIMENSIONS.map((name) => ({ name, max: 100, min: 40 })),
        axisName: { color: t.axis, fontSize: 11 },
        splitLine: { lineStyle: { color: t.split } },
        splitArea: { show: false },
        axisLine: { lineStyle: { color: t.axisLine } },
      },
      series: [
        {
          type: "radar",
          symbolSize: 5,
          data: [
            a && { name: shortName(a.name), value: a.quality, lineStyle: { color: t.ink, width: 2 }, itemStyle: { color: t.ink }, areaStyle: { color: t.inkFadeTop } },
            b && { name: shortName(b.name), value: b.quality, lineStyle: { color: t.signal, width: 2 }, itemStyle: { color: t.signal }, areaStyle: { color: t.signalSoft } },
          ].filter(Boolean),
        },
      ],
    }),
    [a, b, t],
  );
  return <EChart option={option} className="h-80 w-full" ariaLabel="Comparación de calidad de servicio entre dos empresas" />;
}

export function OperatorsAnalysis({ operators }: { operators: OperatorMetrics[] }) {
  const [selected, setSelected] = useState(() => operators.slice(0, 3).map((o) => o.name));
  const [left, setLeft] = useState(operators[0]?.name ?? "");
  const [right, setRight] = useState(operators[1]?.name ?? "");
  const toggle = (name: string) =>
    setSelected((current) => (current.includes(name) ? current.filter((n) => n !== name) : current.length >= 5 ? current : [...current, name]));
  const ranked = operators.toSorted((a, b) => b.punctuality - a.punctuality);

  return (
    <>
      <section aria-labelledby="operators-title" className="flex flex-col gap-3">
        <h2 id="operators-title" className="sr-only">Empresas operadoras</h2>
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground">Recorridos y kilómetros son reales; flota, puntualidad, satisfacción e incidencias son simuladas.</p>
          <SourceBadge source="simulated" />
        </div>
        <OperatorCards operators={operators} />
      </section>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Panel id="punctuality" title="Puntualidad mensual" description="Elige hasta cinco empresas para comparar." actions={<SourceBadge source="simulated" />}>
          <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label="Empresas en el gráfico">
            {operators.map((o) => {
              const on = selected.includes(o.name);
              return (
                <button
                  key={o.name}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggle(o.name)}
                  className={cn(
                    "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium motion-safe:transition-colors",
                    on ? "border-foreground bg-foreground text-background" : "text-muted-foreground hover:border-foreground/30 hover:text-foreground",
                  )}
                >
                  <span aria-hidden className="size-2 rounded-full" style={{ background: o.color ?? "#8a8a8a" }} />
                  {shortName(o.name)}
                </button>
              );
            })}
          </div>
          <PunctualityTrend operators={operators} selected={selected} />
        </Panel>
        <Panel id="radar" title="Calidad de servicio" description="Compara dos empresas en cinco dimensiones." actions={<SourceBadge source="simulated" />}>
          <div className="mb-2 grid grid-cols-2 gap-2">
            {[
              { value: left, set: setLeft, label: "Primera empresa", dot: "bg-foreground" },
              { value: right, set: setRight, label: "Segunda empresa", dot: "bg-identity-accent" },
            ].map(({ value, set, label, dot }) => (
              <label key={label} className="flex min-w-0 items-center gap-2">
                <span aria-hidden className={cn("size-2.5 shrink-0 rounded-full", dot)} />
                <span className="sr-only">{label}</span>
                <NativeSelect value={value} onChange={(e) => set(e.target.value)} className="w-full min-w-0">
                  {operators.map((o) => (
                    <option key={o.name} value={o.name}>
                      {shortName(o.name)}
                    </option>
                  ))}
                </NativeSelect>
              </label>
            ))}
          </div>
          <QualityRadar a={operators.find((o) => o.name === left)} b={operators.find((o) => o.name === right)} />
        </Panel>
      </div>

      <Panel id="ranking" flush title="Ranking de puntualidad" description="Promedio de los últimos 12 meses." actions={<SourceBadge source="simulated" />}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-12">#</TableHead>
              <TableHead>Empresa</TableHead>
              <TableHead className="text-right">Recorridos</TableHead>
              <TableHead className="text-right">Flota</TableHead>
              <TableHead className="text-right">Incidencias por recorrido</TableHead>
              <TableHead className="w-1/4">Puntualidad</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {ranked.map((o, i) => (
              <TableRow key={o.name}>
                <TableCell className="text-muted-foreground tabular-nums">{i + 1}</TableCell>
                <TableCell>
                  <span className="flex items-center gap-2.5">
                    <span aria-hidden className="h-4 w-1 rounded-full" style={{ background: o.color ?? "#8a8a8a" }} />
                    <span className="font-medium">{o.name}</span>
                  </span>
                </TableCell>
                <TableCell className="text-right tabular-nums">{o.routes}</TableCell>
                <TableCell className="text-right tabular-nums">{formatNumber(o.fleet)}</TableCell>
                <TableCell className="text-right tabular-nums">{one(o.incidents / (o.routes || 1))}</TableCell>
                <TableCell>
                  <div className="flex items-center gap-2.5">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                      <div className={cn("h-full rounded-full", o.punctuality < 85 ? "bg-identity-accent" : "bg-foreground")} style={{ width: `${o.punctuality}%` }} />
                    </div>
                    <span className="w-12 text-right font-medium tabular-nums">{one(o.punctuality)} %</span>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Panel>
    </>
  );
}
