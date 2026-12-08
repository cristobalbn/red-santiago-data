"use client";

import { useMemo, useState } from "react";

import { EChart, type EChartOption } from "@/components/charts/echart";
import { categoryAxis, chartAnimation, chartLegend, chartTooltip, escapeHtml, valueAxis } from "@/components/charts/theme";
import { useChartTheme } from "@/components/charts/use-chart-theme";
import { Segmented } from "@/components/dashboard/segmented";

import { DAY_TYPES, type DayType } from "../domain";

const km = (meters: number) => Math.round(meters / 100) / 10;

// ------------------------------------------------------------------ operators

type Operator = { name: string; color: string | null; routes: number; meters: number };

const OPERATOR_METRICS = [
  { id: "routes", label: "Recorridos" },
  { id: "km", label: "Kilómetros" },
] as const;

/** Shortens legal names ("Buses Vule S.A." → "Buses Vule") for the axis. */
function shortName(name: string) {
  return name.replace(/\s+(S\.?A\.?|SpA|Ltda\.?)$/i, "").trim();
}

export function OperatorChart({ operators }: { operators: Operator[] }) {
  const t = useChartTheme();
  const [metric, setMetric] = useState<(typeof OPERATOR_METRICS)[number]["id"]>("routes");
  const option = useMemo<EChartOption>(() => {
    const value = (o: Operator) => (metric === "routes" ? o.routes : km(o.meters));
    const sorted = [...operators].sort((a, b) => value(a) - value(b));
    return {
      ...chartAnimation,
      grid: { left: 8, right: 36, top: 4, bottom: 4, containLabel: true },
      tooltip: chartTooltip({
        axisPointer: { type: "shadow" },
        formatter: (params: { dataIndex: number }[]) => {
          const o = sorted[params[0].dataIndex];
          return `<b>${escapeHtml(o.name)}</b><br/>${o.routes} recorridos · ${km(o.meters).toLocaleString("es-CL")} km de trazado`;
        },
      }),
      xAxis: { ...valueAxis(t), splitLine: { show: false }, axisLabel: { show: false } },
      yAxis: { ...categoryAxis(t), type: "category", data: sorted.map((o) => shortName(o.name)), axisLine: { show: false } },
      series: [
        {
          type: "bar",
          barMaxWidth: 16,
          data: sorted.map((o) => ({ name: o.name, value: value(o), itemStyle: { color: o.color ?? t.muted, borderRadius: [0, 4, 4, 0] } })),
          label: { show: true, position: "right", color: t.axis, fontSize: 11, formatter: (p: { value: number }) => p.value.toLocaleString("es-CL") },
        },
      ],
    };
  }, [operators, metric, t]);

  return (
    <div className="flex flex-col gap-3">
      <Segmented label="Métrica por operador" options={OPERATOR_METRICS} value={metric} onChange={setMetric} />
      <EChart option={option} className="h-[26rem] w-full" ariaLabel={`${metric === "routes" ? "Recorridos" : "Kilómetros"} por empresa operadora`} />
    </div>
  );
}

// ------------------------------------------------------------------ comunas

type Comuna = { comuna: string; stops: number; routes: number };

const COMUNA_METRICS = [
  { id: "stops", label: "Paraderos" },
  { id: "routes", label: "Recorridos" },
] as const;

export function ComunaChart({ comunas }: { comunas: Comuna[] }) {
  const t = useChartTheme();
  const [metric, setMetric] = useState<(typeof COMUNA_METRICS)[number]["id"]>("stops");
  const [showAll, setShowAll] = useState(false);
  const option = useMemo<EChartOption>(() => {
    const ranked = [...comunas].sort((a, b) => b[metric] - a[metric]);
    const shown = (showAll ? ranked : ranked.slice(0, 12)).reverse();
    const max = ranked[0]?.[metric] ?? 0;
    return {
      ...chartAnimation,
      grid: { left: 8, right: 36, top: 4, bottom: 4, containLabel: true },
      tooltip: chartTooltip({
        axisPointer: { type: "shadow" },
        formatter: (params: { dataIndex: number }[]) => {
          const c = shown[params[0].dataIndex];
          return `<b>${escapeHtml(c.comuna)}</b><br/>${c.stops.toLocaleString("es-CL")} paraderos · ${c.routes} recorridos`;
        },
      }),
      xAxis: { ...valueAxis(t), splitLine: { show: false }, axisLabel: { show: false } },
      yAxis: { ...categoryAxis(t), type: "category", data: shown.map((c) => c.comuna), axisLine: { show: false } },
      series: [
        {
          type: "bar",
          barMaxWidth: 14,
          data: shown.map((c) => ({
            name: c.comuna,
            value: c[metric],
            // The top of the ranking carries the signal color; the rest fades to ink.
            itemStyle: { color: c[metric] === max ? t.signal : t.ink, opacity: c[metric] === max ? 1 : 0.35 + (0.55 * c[metric]) / (max || 1), borderRadius: [0, 4, 4, 0] },
          })),
          label: { show: true, position: "right", color: t.axis, fontSize: 11, formatter: (p: { value: number }) => p.value.toLocaleString("es-CL") },
        },
      ],
    };
  }, [comunas, metric, showAll, t]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented label="Métrica por comuna" options={COMUNA_METRICS} value={metric} onChange={setMetric} />
        <Segmented
          label="Cantidad de comunas"
          options={[{ id: "top", label: "Top 12" }, { id: "all", label: `Todas (${comunas.length})` }]}
          value={showAll ? "all" : "top"}
          onChange={(value) => setShowAll(value === "all")}
        />
      </div>
      <EChart
        option={option}
        className={showAll ? "h-[56rem] w-full" : "h-[26rem] w-full"}
        ariaLabel={`${metric === "stops" ? "Paraderos" : "Recorridos"} por comuna`}
      />
    </div>
  );
}

// ------------------------------------------------------------------ service by hour

export function ServiceHoursChart({ byHour }: { byHour: Partial<Record<DayType, number[]>> }) {
  const t = useChartTheme();
  const [selectedDay, setDay] = useState<DayType>("weekday");
  const availableDays = DAY_TYPES.filter(({ id }) => byHour[id]?.length);
  const day = byHour[selectedDay]?.length ? selectedDay : availableDays[0]?.id ?? selectedDay;
  const option = useMemo<EChartOption>(
    () => ({
      ...chartAnimation,
      grid: { left: 36, right: 12, top: 36, bottom: 24 },
      legend: chartLegend(t),
      tooltip: chartTooltip({ valueFormatter: (value: unknown) => `${value} recorridos` }),
      xAxis: { ...categoryAxis(t), boundaryGap: false, data: Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, "0")}:00`) },
      yAxis: { ...valueAxis(t), minInterval: 1 },
      series: DAY_TYPES.filter(({ id }) => byHour[id]?.length).map(({ id, label }) => {
        const active = id === day;
        return {
          name: label,
          type: "line",
          smooth: 0.25,
          symbol: "none",
          z: active ? 3 : 1,
          data: byHour[id],
          lineStyle: { width: active ? 2.5 : 1.25, color: active ? t.signal : t.muted, opacity: active ? 1 : 0.6 },
          itemStyle: { color: active ? t.signal : t.muted },
          areaStyle: {
            opacity: active ? 1 : 0,
            color: {
              type: "linear", x: 0, y: 0, x2: 0, y2: 1,
              colorStops: [{ offset: 0, color: t.signalSoft }, { offset: 1, color: "rgba(0,0,0,0)" }],
            },
          },
        };
      }),
    }),
    [byHour, day, t],
  );

  const points = byHour[day];
  if (!points?.length) return null;
  const peak = Math.max(...points);
  const peakHour = points.indexOf(peak);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented label="Tipo de día" options={availableDays} value={day} onChange={setDay} />
        <p className="text-xs text-muted-foreground">
          Máximo: <span className="font-medium text-foreground tabular-nums">{peak}</span> recorridos a las{" "}
          <span className="font-medium text-foreground tabular-nums">{String(peakHour).padStart(2, "0")}:00</span>
        </p>
      </div>
      <EChart option={option} className="h-72 w-full" ariaLabel="Recorridos en servicio por hora del día" />
    </div>
  );
}

// ------------------------------------------------------------------ route length

export function LengthHistogram({ bins }: { bins: { from: number; count: number }[] }) {
  const t = useChartTheme();
  const option = useMemo<EChartOption>(() => {
    const max = Math.max(...bins.map((b) => b.count));
    const label = (b: { from: number }, i: number) => (i === bins.length - 1 ? `${b.from}+` : `${b.from}–${b.from + (bins[1]?.from ?? 4)}`);
    return {
      ...chartAnimation,
      grid: { left: 36, right: 8, top: 12, bottom: 40 },
      tooltip: chartTooltip({ axisPointer: { type: "shadow" }, valueFormatter: (value: unknown) => `${value} sentidos` }),
      xAxis: { ...categoryAxis(t), data: bins.map(label), name: "km por sentido", nameLocation: "middle", nameGap: 26, nameTextStyle: { color: t.axis, fontSize: 11 } },
      yAxis: { ...valueAxis(t), minInterval: 1 },
      series: [
        {
          type: "bar",
          barCategoryGap: "18%",
          data: bins.map((b) => ({ value: b.count, itemStyle: { color: b.count === max ? t.signal : t.ink, borderRadius: [4, 4, 0, 0] } })),
        },
      ],
    };
  }, [bins, t]);

  return <EChart option={option} className="h-64 w-full" ariaLabel="Distribución del largo de los recorridos" />;
}
