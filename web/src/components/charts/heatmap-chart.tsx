"use client";

import { useMemo } from "react";

import { EChart, type EChartOption } from "./echart";
import { categoryAxis, chartTooltip, escapeHtml } from "./theme";
import { useChartTheme } from "./use-chart-theme";

type HeatmapChartProps = {
  xLabels: string[];
  yLabels: string[];
  /** [xIndex, yIndex, value] */
  values: [number, number, number][];
  unit: string;
  ariaLabel: string;
  className?: string;
};

/** Grid of cells colored from the surface tone to the signal red. */
export function HeatmapChart({ xLabels, yLabels, values, unit, ariaLabel, className }: HeatmapChartProps) {
  const t = useChartTheme();
  const option = useMemo<EChartOption>(() => {
    const max = Math.max(...values.map((v) => v[2]));
    return {
      animationDuration: 600,
      grid: { left: 8, right: 8, top: 8, bottom: 48, containLabel: true },
      tooltip: chartTooltip({
        trigger: "item",
        formatter: (p: { value: [number, number, number] }) =>
          `${escapeHtml(yLabels[p.value[1]])} · ${escapeHtml(xLabels[p.value[0]])}<br/><b>${p.value[2].toLocaleString("es-CL")}</b> ${escapeHtml(unit)}`,
      }),
      xAxis: { ...categoryAxis(t), data: xLabels, splitArea: { show: false } },
      yAxis: { ...categoryAxis(t), data: yLabels, axisLine: { show: false } },
      visualMap: {
        min: 0,
        max,
        calculable: false,
        text: [Math.round(max).toLocaleString("es-CL"), "0"],
        textGap: 8,
        orient: "horizontal",
        left: "center",
        bottom: 0,
        itemWidth: 10,
        itemHeight: 140,
        textStyle: { color: t.axis, fontSize: 11 },
        inRange: { color: [t.split, t.signalSoft.replace(/[\d.]+\)$/, "0.45)"), t.signal] },
      },
      series: [
        {
          type: "heatmap",
          data: values,
          itemStyle: { borderColor: t.surface, borderWidth: 2, borderRadius: 4 },
          emphasis: { itemStyle: { borderColor: t.ink, borderWidth: 1 } },
        },
      ],
    };
  }, [xLabels, yLabels, values, unit, t]);

  return <EChart option={option} className={className ?? "h-80 w-full"} ariaLabel={ariaLabel} />;
}
