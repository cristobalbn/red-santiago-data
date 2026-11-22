"use client";

import { Gauge, Moon, Sunrise, Timer } from "lucide-react";
import { useMemo, useState } from "react";

import { EChart, type EChartOption } from "@/components/charts/echart";
import { HeatmapChart } from "@/components/charts/heatmap-chart";
import { categoryAxis, chartAnimation, chartLegend, chartTooltip, valueAxis } from "@/components/charts/theme";
import { useChartTheme } from "@/components/charts/use-chart-theme";
import { Panel } from "@/components/dashboard/panel";
import { Segmented } from "@/components/dashboard/segmented";
import { SourceBadge } from "@/components/dashboard/source-badge";
import { StatTile } from "@/components/dashboard/stat-tile";

import { type DayKind, headwayMatrix, speedByHour, waitDistribution } from "../../demo";
import { DAY_TYPES, serviceWindow } from "../../domain";

type Window = { routeCode: string; dayType: string; startTime: string | null; endTime: string | null };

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

function SpeedChart({ day }: { day: DayKind }) {
  const t = useChartTheme();
  const option = useMemo<EChartOption>(() => {
    const values = speedByHour(day);
    const min = Math.min(...values.slice(5, 23));
    return {
      ...chartAnimation,
      grid: { left: 40, right: 12, top: 16, bottom: 28 },
      tooltip: chartTooltip({ valueFormatter: (v: unknown) => `${Number(v).toFixed(1)} km/h` }),
      xAxis: { ...categoryAxis(t), boundaryGap: false, data: values.map((_, h) => `${String(h).padStart(2, "0")}:00`) },
      yAxis: { ...valueAxis(t), min: 10, axisLabel: { color: t.axis, fontSize: 11, formatter: "{value} km/h" } },
      series: [
        {
          type: "line",
          smooth: 0.35,
          symbol: "none",
          data: values,
          lineStyle: { width: 2.5, color: t.ink },
          areaStyle: { color: { type: "linear", x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: t.inkFadeTop }, { offset: 1, color: t.inkFadeBottom }] } },
          markLine: {
            silent: true,
            symbol: "none",
            label: { formatter: "Más lento", color: t.signal, fontSize: 11, position: "insideEndTop" },
            lineStyle: { color: t.signal, type: "dashed", width: 1 },
            data: [{ yAxis: min }],
          },
        },
      ],
    };
  }, [day, t]);
  return <EChart option={option} className="h-72 w-full" ariaLabel="Velocidad comercial promedio por hora" />;
}

function WaitChart() {
  const t = useChartTheme();
  const option = useMemo<EChartOption>(() => {
    const data = waitDistribution();
    return {
      ...chartAnimation,
      grid: { left: 36, right: 8, top: 16, bottom: 40 },
      tooltip: chartTooltip({ axisPointer: { type: "shadow" }, valueFormatter: (v: unknown) => `${v} % de los viajes` }),
      xAxis: { ...categoryAxis(t), data: data.map((d) => d.bucket), name: "minutos de espera", nameLocation: "middle", nameGap: 26, nameTextStyle: { color: t.axis, fontSize: 11 } },
      yAxis: { ...valueAxis(t), axisLabel: { color: t.axis, fontSize: 11, formatter: "{value} %" } },
      series: [
        {
          type: "bar",
          barCategoryGap: "22%",
          data: data.map((d, i) => ({ value: Math.round(d.share * 1000) / 10, itemStyle: { color: i >= 4 ? t.signal : t.ink, borderRadius: [4, 4, 0, 0] } })),
        },
      ],
    };
  }, [t]);
  return <EChart option={option} className="h-72 w-full" ariaLabel="Distribución de tiempos de espera" />;
}

export function TimesAnalysis({ schedules, zones }: { schedules: Window[]; zones: string[] }) {
  const [day, setDay] = useState<DayKind>("weekday");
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
  const headway = useMemo(() => headwayMatrix(zones), [zones]);
  const slowest = Math.min(...speedByHour(day).slice(5, 23));

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented label="Tipo de día" options={DAY_TYPES} value={day} onChange={(v) => setDay(v as DayKind)} />
        <p className="text-xs text-muted-foreground">Afecta a todos los indicadores de esta pestaña.</p>
      </div>

      <dl aria-label="Tiempos en cifras" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile surface="board" icon={Sunrise} label="Primera salida" value={stats ? hhmm(stats.first) : "—"} hint="La más temprana desde las 04:00 · real" />
        <StatTile icon={Moon} label="Última salida" value={stats ? hhmm(stats.last) : "—"} hint="Hasta las 03:59 del día siguiente · real" />
        <StatTile icon={Timer} label="Horas de servicio" value={stats ? `${stats.span.toFixed(1).replace(".", ",")} h` : "—"} hint="Promedio por sentido · real" />
        <StatTile icon={Gauge} label="Velocidad en punta" value={`${slowest.toFixed(1).replace(".", ",")} km/h`} hint="La hora más lenta · simulado" />
      </dl>

      <Panel id="departures" title="Primeras y últimas salidas" description={`Cuándo empieza y termina el servicio de cada sentido (${pairs.length} sentidos con horario).`} actions={<SourceBadge source="real" />}>
        <DepartureChart windows={pairs} />
      </Panel>

      <div className="grid gap-3 xl:grid-cols-2">
        <Panel id="speed" title="Velocidad comercial por hora" description="La congestión de las puntas baja la velocidad de toda la red." actions={<SourceBadge source="simulated" />}>
          <SpeedChart day={day} />
        </Panel>
        <Panel id="wait" title="Tiempo de espera" description="Porcentaje de viajes según cuánto se esperó el bus." actions={<SourceBadge source="simulated" />}>
          <WaitChart />
        </Panel>
      </div>

      <Panel id="headway" title="Frecuencia por zona y hora" description="Buses por hora en un día laboral. Las zonas salen del código real de cada recorrido." actions={<SourceBadge source="simulated" />}>
        <HeatmapChart
          xLabels={headway.hours.map((h) => `${String(h).padStart(2, "0")}:00`)}
          yLabels={zones}
          values={headway.values}
          unit="buses por hora"
          ariaLabel="Buses por hora según zona y hora del día"
          className="h-[26rem] w-full"
        />
      </Panel>
    </>
  );
}
