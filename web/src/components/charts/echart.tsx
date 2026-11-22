"use client";

import type { EChartsCoreOption, ECharts } from "echarts/core";
import { useEffect, useRef } from "react";

import { CHART_FONT } from "./theme";

export type EChartOption = EChartsCoreOption;

type EChartProps = {
  option: EChartOption;
  className?: string;
  ariaLabel: string;
  /** Called with the data index of a clicked mark. */
  onSelect?: (dataIndex: number) => void;
  /** Called with the data item of a clicked mark (for series built from objects). */
  onSelectItem?: (data: unknown) => void;
};

function withDefaults(option: EChartOption): EChartOption {
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const themed = { textStyle: { fontFamily: CHART_FONT }, ...option };
  return reduceMotion ? { ...themed, animation: false } : themed;
}

/**
 * Thin React wrapper: loads ECharts on demand (browser only), creates the chart
 * once, updates the option and resizes with its container.
 */
export function EChart({ option, className, ariaLabel, onSelect, onSelectItem }: EChartProps) {
  const ref = useRef<HTMLDivElement>(null);
  const chart = useRef<ECharts | null>(null);
  const latest = useRef(option);
  const select = useRef(onSelect);
  const selectItem = useRef(onSelectItem);

  useEffect(() => {
    select.current = onSelect;
    selectItem.current = onSelectItem;
  }, [onSelect, onSelectItem]);

  useEffect(() => {
    let disposed = false;
    let observer: ResizeObserver | undefined;
    import("./echarts-setup").then(({ echarts }) => {
      if (disposed || !ref.current) return;
      const instance = echarts.init(ref.current, null, { renderer: "canvas" });
      chart.current = instance;
      instance.on("click", (params) => {
        if (typeof params.dataIndex === "number") select.current?.(params.dataIndex);
        selectItem.current?.(params.data);
      });
      instance.setOption(withDefaults(latest.current), { notMerge: true });
      observer = new ResizeObserver(() => instance.resize());
      observer.observe(ref.current);
    });
    return () => {
      disposed = true;
      observer?.disconnect();
      chart.current?.dispose();
      chart.current = null;
    };
  }, []);

  useEffect(() => {
    latest.current = option;
    chart.current?.setOption(withDefaults(option), { notMerge: true });
  }, [option]);

  return <div ref={ref} role="img" aria-label={ariaLabel} className={className} />;
}
