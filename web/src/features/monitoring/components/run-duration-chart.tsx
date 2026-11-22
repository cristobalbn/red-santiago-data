"use client";

import { useMemo } from "react";

import { EChart, type EChartOption } from "@/components/charts/echart";
import { categoryAxis, chartAnimation, chartLegend, chartTooltip, valueAxis } from "@/components/charts/theme";
import { useChartTheme } from "@/components/charts/use-chart-theme";

export type DurationPoint = { label: string; minutes: number; errors: number };

export function RunDurationChart({ points }: { points: DurationPoint[] }) {
  const t = useChartTheme();
  const option = useMemo<EChartOption>(
    () => ({
      ...chartAnimation,
      grid: { left: 40, right: 40, top: 44, bottom: 28 },
      legend: chartLegend(t),
      tooltip: chartTooltip(),
      xAxis: { ...categoryAxis(t), data: points.map((p) => p.label) },
      yAxis: [
        { ...valueAxis(t), name: "min" },
        { ...valueAxis(t), name: "errores", minInterval: 1, splitLine: { show: false } },
      ],
      series: [
        {
          name: "Duración (min)",
          type: "bar",
          data: points.map((p) => Math.round(p.minutes * 10) / 10),
          barMaxWidth: 26,
          itemStyle: { color: t.ink, borderRadius: [5, 5, 1, 1] },
          emphasis: { itemStyle: { color: t.graphite } },
        },
        {
          name: "Recorridos con error",
          type: "line",
          yAxisIndex: 1,
          data: points.map((p) => p.errors),
          symbol: "circle",
          symbolSize: 7,
          lineStyle: { width: 2.25, color: t.signal },
          itemStyle: { color: t.signal, borderColor: t.surface, borderWidth: 2 },
          z: 3,
        },
      ],
    }),
    [points, t],
  );

  return (
    <EChart
      option={option}
      className="h-72 w-full"
      ariaLabel={`Duración y errores de las últimas ${points.length} ingestas`}
    />
  );
}
