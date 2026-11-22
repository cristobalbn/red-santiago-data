"use client";

import { useMemo } from "react";

import { EChart, type EChartOption } from "@/components/charts/echart";

export type DurationPoint = { label: string; minutes: number; errors: number };

const AXIS = { color: "#71717a" };
const GRID_LINE = { lineStyle: { color: "#f4f4f5" } };

export function RunDurationChart({ points }: { points: DurationPoint[] }) {
  const option = useMemo<EChartOption>(
    () => ({
      grid: { left: 44, right: 44, top: 32, bottom: 32 },
      legend: { top: 0, right: 0, textStyle: AXIS },
      tooltip: { trigger: "axis" },
      xAxis: {
        type: "category",
        data: points.map((p) => p.label),
        axisTick: { show: false },
        axisLabel: AXIS,
        axisLine: { lineStyle: { color: "#e4e4e7" } },
      },
      yAxis: [
        { type: "value", name: "min", axisLabel: AXIS, nameTextStyle: AXIS, splitLine: GRID_LINE },
        { type: "value", name: "errores", minInterval: 1, axisLabel: AXIS, nameTextStyle: AXIS, splitLine: { show: false } },
      ],
      series: [
        {
          name: "Duración (min)",
          type: "bar",
          data: points.map((p) => Math.round(p.minutes * 10) / 10),
          barMaxWidth: 28,
          itemStyle: { color: "#2563eb", borderRadius: [4, 4, 0, 0] },
        },
        {
          name: "Recorridos con error",
          type: "line",
          yAxisIndex: 1,
          data: points.map((p) => p.errors),
          symbolSize: 6,
          lineStyle: { width: 2, color: "#dc2626" },
          itemStyle: { color: "#dc2626" },
        },
      ],
    }),
    [points],
  );

  return (
    <EChart
      option={option}
      className="h-64 w-full"
      ariaLabel={`Duración y errores de las últimas ${points.length} ingestas`}
    />
  );
}
