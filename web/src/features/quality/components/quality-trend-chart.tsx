"use client";

import { useMemo } from "react";

import { EChart, type EChartOption } from "@/components/charts/echart";
import { categoryAxis, chartAnimation, chartTooltip, valueAxis } from "@/components/charts/theme";
import { useChartTheme } from "@/components/charts/use-chart-theme";

export type TrendPoint = { label: string; compliance: number; failed: number };

export function QualityTrendChart({ points }: { points: TrendPoint[] }) {
  const t = useChartTheme();
  const option = useMemo<EChartOption>(
    () => ({
      ...chartAnimation,
      grid: { left: 44, right: 16, top: 16, bottom: 28 },
      tooltip: chartTooltip({ valueFormatter: (value: unknown) => `${Number(value).toFixed(1)} %` }),
      xAxis: { ...categoryAxis(t), data: points.map((p) => p.label) },
      yAxis: { ...valueAxis(t), min: 0, max: 100, axisLabel: { color: t.axis, fontSize: 11, formatter: "{value} %" } },
      series: [
        {
          name: "Cumplimiento",
          type: "line",
          data: points.map((p) => Math.round(p.compliance * 1000) / 10),
          smooth: false,
          symbol: "circle",
          symbolSize: 7,
          lineStyle: { width: 2.25, color: t.ink },
          itemStyle: { color: t.ink, borderColor: t.surface, borderWidth: 2 },
          areaStyle: {
            color: {
              type: "linear",
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: t.inkFadeTop },
                { offset: 1, color: t.inkFadeBottom },
              ],
            },
          },
          markLine: {
            silent: true,
            symbol: "none",
            label: { show: false },
            lineStyle: { color: t.signal, type: "dashed", width: 1, opacity: 0.6 },
            data: [{ yAxis: 100 }],
          },
        },
      ],
    }),
    [points, t],
  );

  return (
    <EChart
      option={option}
      className="h-60 w-full"
      ariaLabel={`Cumplimiento de calidad en las últimas ${points.length} ejecuciones de dbt`}
    />
  );
}
