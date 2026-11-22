"use client";

import { useMemo } from "react";

import { EChart, type EChartOption } from "@/components/charts/echart";
import { categoryAxis, chartAnimation, chartTooltip, escapeHtml, valueAxis } from "@/components/charts/theme";
import { useChartTheme } from "@/components/charts/use-chart-theme";

type StopSpacingChartProps = {
  /** Meters from the previous stop (null for the first stop or unknown positions). */
  gaps: (number | null)[];
  names: string[];
  color: string;
  onSelect: (index: number) => void;
};

/** One bar per stop: how far it is from the previous one. Gaps over 1 km stand out. */
export function StopSpacingChart({ gaps, names, color, onSelect }: StopSpacingChartProps) {
  const t = useChartTheme();
  const option = useMemo<EChartOption>(
    () => ({
      ...chartAnimation,
      animationDelay: (index: number) => index * 8,
      grid: { left: 44, right: 8, top: 16, bottom: 28 },
      tooltip: chartTooltip({
        axisPointer: { type: "shadow" },
        formatter: (params: { dataIndex: number; value: number | null }[]) => {
          const { dataIndex, value } = params[0];
          if (dataIndex === 0 || value === null) return `<b>${escapeHtml(names[dataIndex] ?? "")}</b><br/>Inicio del recorrido`;
          return `${escapeHtml(names[dataIndex - 1] ?? "")} →<br/><b>${escapeHtml(names[dataIndex] ?? "")}</b><br/>${Math.round(value).toLocaleString("es-CL")} m`;
        },
      }),
      xAxis: { ...categoryAxis(t), data: names.map((_, i) => String(i + 1)), name: "Paradero n.º", nameLocation: "middle", nameGap: 20, nameTextStyle: { color: t.axis, fontSize: 11 } },
      yAxis: { ...valueAxis(t), axisLabel: { color: t.axis, fontSize: 11, formatter: (v: number) => (v >= 1000 ? `${v / 1000} km` : `${v} m`) } },
      series: [
        {
          type: "bar",
          barCategoryGap: "25%",
          cursor: "pointer",
          data: gaps.map((gap) => ({
            value: gap === null ? null : Math.round(gap),
            itemStyle: { color: gap !== null && gap > 1000 ? t.signal : color, borderRadius: [3, 3, 0, 0] },
          })),
          markLine: {
            silent: true,
            symbol: "none",
            label: { show: true, formatter: "1 km", color: t.axis, fontSize: 10, position: "insideEndTop" },
            lineStyle: { color: t.signal, type: "dashed", width: 1, opacity: 0.5 },
            data: [{ yAxis: 1000 }],
          },
        },
      ],
    }),
    [gaps, names, color, t],
  );

  return (
    <EChart
      option={option}
      className="h-64 w-full"
      ariaLabel="Distancia entre paraderos consecutivos"
      onSelect={onSelect}
    />
  );
}
