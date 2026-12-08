"use client";

import type { EChartsCoreOption, ECharts } from "echarts/core";
import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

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
  // A stable id per series lets an update move its marks instead of drawing new ones.
  const ids = new Set<string>();
  const series = Array.isArray(option.series)
    ? option.series.map((entry: { id?: string; name?: string }, index: number) => {
        // Two series may share a name (comparing a selection with itself); ids cannot.
        const wanted = entry.id ?? entry.name ?? `series-${index}`;
        const id = ids.has(wanted) ? `${wanted}-${index}` : wanted;
        ids.add(id);
        return { ...entry, id };
      })
    : option.series;
  return { ...themed, series, ...(reduceMotion ? { animation: false } : {}) };
}

/** Everything is merged so data can morph; series that are gone are dropped. */
const UPDATE = { replaceMerge: ["series"] };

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
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    select.current = onSelect;
    selectItem.current = onSelectItem;
  }, [onSelect, onSelectItem]);

  useEffect(() => {
    const container = ref.current;
    if (!container) return;
    let disposed = false;
    let resize: ResizeObserver | undefined;
    const visibility = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      visibility.disconnect();
      import("./echarts-setup").then(({ echarts }) => {
        if (disposed) return;
        const instance = echarts.init(container, null, { renderer: "canvas" });
        chart.current = instance;
        instance.on("click", (params) => {
          if (typeof params.dataIndex === "number") select.current?.(params.dataIndex);
          selectItem.current?.(params.data);
        });
        instance.setOption(withDefaults(latest.current));
        resize = new ResizeObserver(() => instance.resize());
        resize.observe(container);
        setStatus("ready");
      }).catch(() => {
        if (disposed) return;
        chart.current?.dispose();
        chart.current = null;
        setStatus("error");
      });
    }, { rootMargin: "120px 0px" });
    visibility.observe(container);
    return () => {
      disposed = true;
      visibility.disconnect();
      resize?.disconnect();
      chart.current?.dispose();
      chart.current = null;
    };
  }, []);

  useEffect(() => {
    latest.current = option;
    chart.current?.setOption(withDefaults(option), UPDATE);
  }, [option]);

  return (
    <div className={cn("relative", className)}>
      <div ref={ref} role="img" aria-label={ariaLabel} className="size-full" />
      {status !== "ready" && (
        <p role="status" className="pointer-events-none absolute inset-0 grid place-items-center px-4 text-center text-sm text-muted-foreground">
          {status === "loading" ? "Cargando gráfico…" : "No se pudo cargar el gráfico. Recarga la página para reintentar."}
        </p>
      )}
    </div>
  );
}
