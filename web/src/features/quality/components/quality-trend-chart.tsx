"use client";

import { useMemo } from "react";

import { EChart, type EChartOption } from "@/components/charts/echart";

export type TrendPoint = { label: string; compliance: number; failed: number };

export function QualityTrendChart({ points }: { points: TrendPoint[] }) {
  const option = useMemo<EChartOption>(
    () => ({
      grid: { left: 44, right: 16, top: 16, bottom: 32 },
      tooltip: {
        trigger: "axis",
        valueFormatter: (value: unknown) => `${Number(value).toFixed(1)} %`,
      },
      xAxis: {
        type: "category",
        data: points.map((p) => p.label),
        axisTick: { show: false },
        axisLabel: { color: "#71717a" },
        axisLine: { lineStyle: { color: "#e4e4e7" } },
      },
      yAxis: {
        type: "value",
        min: 0,
        max: 100,
        axisLabel: { formatter: "{value} %", color: "#71717a" },
        splitLine: { lineStyle: { color: "#f4f4f5" } },
      },
      series: [
        {
          name: "Cumplimiento",
          type: "line",
          data: points.map((p) => Math.round(p.compliance * 1000) / 10),
          smooth: false,
          symbolSize: 6,
          lineStyle: { width: 2, color: "#2563eb" },
          itemStyle: { color: "#2563eb" },
          areaStyle: { color: "rgba(37, 99, 235, 0.08)" },
        },
      ],
    }),
    [points],
  );

  return (
    <EChart
      option={option}
      className="h-56 w-full"
      ariaLabel={`Cumplimiento de calidad en las últimas ${points.length} ejecuciones de dbt`}
    />
  );
}
