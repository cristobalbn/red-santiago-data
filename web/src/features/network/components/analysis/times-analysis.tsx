"use client";

import { Moon, Sunrise, Timer } from "lucide-react";
import { useMemo, useState } from "react";

import { EChart, type EChartOption } from "@/components/charts/echart";
import { categoryAxis, chartAnimation, chartLegend, chartTooltip, valueAxis } from "@/components/charts/theme";
import { useChartTheme } from "@/components/charts/use-chart-theme";
import { Panel } from "@/components/dashboard/panel";
import { Segmented } from "@/components/dashboard/segmented";
import { SourceBadge } from "@/components/dashboard/source-badge";
import { StatTile } from "@/components/dashboard/stat-tile";

import { DAY_TYPES, serviceWindow, type DayType } from "../../domain";

type Window = { dayType: string; startTime: string | null; endTime: string | null };

const hhmm = (minutes: number) => {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

/** The operating day runs from 04:00 to 03:59; night services start after midnight. */
const DAY_START = 240;
const sinceDayStart = (minute: number) => (((minute - DAY_START) % 1440) + 1440) % 1440;

/** Real: when the first and last departures of each direction happen (30-minute buckets). */
function DepartureChart({ windows }: { windows: [number, number][] }) {
  const t = useChartTheme();
  const option = useMemo<EChartOption>(() => {
    // Buckets from 04:00 to 03:30 next day.
    const labels = Array.from({ length: 48 }, (_, i) => hhmm(240 + i * 30));
    const bucket = (minute: number) => Math.floor(sinceDayStart(minute) / 30);
    const first = Array(48).fill(0);
    const last = Array(48).fill(0);
    for (const [start, end] of windows) {
      first[bucket(start)]++;
      last[bucket(end)]++;
    }
    return {
      ...chartAnimation,
      grid: { left: 36, right: 12, top: 36, bottom: 28 },
      legend: chartLegend(t),
      tooltip: chartTooltip({ axisPointer: { type: "shadow" }, valueFormatter: (v: unknown) => `${v} sentidos` }),
      xAxis: { ...categoryAxis(t), data: labels },
      yAxis: { ...valueAxis(t), minInterval: 1 },
      series: [
        { name: "Primera salida", type: "bar", stack: "s", barCategoryGap: "20%", data: first, itemStyle: { color: t.ink, borderRadius: [3, 3, 0, 0] } },
        { name: "Última salida", type: "bar", stack: "s", data: last, itemStyle: { color: t.signal, borderRadius: [3, 3, 0, 0] } },
      ],
    };
  }, [windows, t]);
  return <EChart option={option} className="h-72 w-full" ariaLabel="Distribución de primeras y últimas salidas" />;
}

export function TimesAnalysis({ schedules }: { schedules: Window[] }) {
  const [day, setDay] = useState<DayType>("weekday");
  const pairs = useMemo(
    () =>
      schedules
        .filter((s) => s.dayType === day)
        .map((s) => serviceWindow(s.startTime, s.endTime))
        .filter((w): w is [number, number] => w !== null),
    [schedules, day],
  );
  const stats = useMemo(() => {
    if (pairs.length === 0) return null;
    const starts = pairs.map((p) => sinceDayStart(p[0]));
    const ends = pairs.map((p) => sinceDayStart(p[1]));
    return {
      first: Math.min(...starts) + DAY_START,
      last: Math.max(...ends) + DAY_START,
      span: pairs.reduce((t, [s, e]) => t + (e - s), 0) / pairs.length / 60,
    };
  }, [pairs]);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented label="Tipo de día" options={DAY_TYPES} value={day} onChange={setDay} />
        <p className="text-xs text-muted-foreground">Afecta a todos los indicadores de esta pestaña.</p>
      </div>

      <dl aria-label="Tiempos en cifras" className="grid gap-3 sm:grid-cols-3">
        <StatTile surface="board" icon={Sunrise} label="Primera salida" value={stats ? hhmm(stats.first) : "—"} hint="La más temprana desde las 04:00 · real" />
        <StatTile icon={Moon} label="Última salida" value={stats ? hhmm(stats.last) : "—"} hint="Hasta las 03:59 del día siguiente · real" />
        <StatTile icon={Timer} label="Horas de servicio" value={stats ? `${stats.span.toFixed(1).replace(".", ",")} h` : "—"} hint="Promedio por sentido · real" />
      </dl>

      <Panel id="departures" title="Primeras y últimas salidas" description={`Cuándo empieza y termina el servicio de cada sentido (${pairs.length} sentidos con horario).`} actions={<SourceBadge />}>
        <DepartureChart windows={pairs} />
      </Panel>
    </>
  );
}
