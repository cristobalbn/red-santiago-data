"use client";

import { useMemo, useState } from "react";

import { EChart, type EChartOption } from "@/components/charts/echart";

export type ActivityPoint = {
  label: string;
  changes: number | null;
  errors: number | null;
};

const views = [
  { id: "all", label: "Todo" },
  { id: "changes", label: "Cambios" },
  { id: "errors", label: "Errores" },
] as const;

type View = (typeof views)[number]["id"];

const COLORS = { changes: "#ff5265", errors: "#bdbdbd", axis: "#b4b4b4" };

export function OverviewActivityChart({ points }: { points: ActivityPoint[] }) {
  const [view, setView] = useState<View>("all");
  const option = useMemo<EChartOption>(
    () => ({
      animationDuration: 740,
      animationEasing: "cubicOut",
      grid: { left: 32, right: 12, top: 15, bottom: 27 },
      tooltip: {
        trigger: "axis",
        backgroundColor: "#171717",
        borderColor: "#454545",
        textStyle: { color: "#fafafa", fontSize: 12 },
        confine: true,
        axisPointer: { lineStyle: { color: "#777", type: "dashed" } },
      },
      xAxis: {
        type: "category",
        data: points.map(({ label }) => label),
        axisTick: { show: false },
        axisLine: { lineStyle: { color: "#494949" } },
        axisLabel: {
          color: COLORS.axis,
          hideOverlap: true,
          formatter: (value: string) => value.slice(0, 5),
        },
      },
      yAxis: {
        type: "value",
        minInterval: 1,
        axisLabel: { color: COLORS.axis },
        splitLine: { lineStyle: { color: "#ffffff26", type: "dashed" } },
      },
      series: [
        ...(view === "changes"
          ? []
          : [{
              name: "Errores",
              type: "bar",
              barMaxWidth: 20,
              itemStyle: { color: COLORS.errors, opacity: 0.55, borderRadius: [3, 3, 0, 0] },
              data: points.map(({ errors }) => errors),
            }]),
        ...(view === "errors"
          ? []
          : [{
              name: "Cambios",
              type: "line",
              symbol: "circle",
              symbolSize: 7,
              lineStyle: { color: COLORS.changes, width: 2.5 },
              itemStyle: { color: COLORS.changes },
              areaStyle: { color: "#ff526518" },
              data: points.map(({ changes }) => changes),
              z: 3,
            }]),
      ],
    }),
    [points, view],
  );

  const visible = view === "all" ? "Cambios y errores" : view === "changes" ? "Cambios" : "Errores";
  const period = points.length === 1 ? "del último barrido" : `de los últimos ${points.length} barridos`;

  return (
    <>
      <div className="flex w-fit max-w-full flex-wrap gap-0.5 rounded-lg border border-activity-line bg-activity p-0.5" role="group" aria-label="Serie del gráfico">
        {views.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-pressed={view === id}
            onClick={() => setView(id)}
            className="flex min-h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-activity-muted outline-offset-1 hover:text-activity-foreground focus-visible:outline-2 focus-visible:outline-activity-changes aria-pressed:bg-activity-line aria-pressed:text-activity-foreground motion-safe:transition-colors"
          >
            {id !== "all" ? (
              <span
                aria-hidden
                className={id === "changes" ? "size-1.5 rounded-full bg-activity-changes" : "size-1.5 rounded-full bg-activity-errors"}
              />
            ) : null}
            {label}
          </button>
        ))}
      </div>
      <EChart option={option} className="h-32 min-w-0 w-full sm:h-36" ariaLabel={`${visible} ${period}`} />
      <table className="sr-only">
        <caption>Datos del gráfico de actividad por barrido</caption>
        <thead>
          <tr>
            <th scope="col">Fecha</th>
            {view !== "errors" ? <th scope="col">Cambios</th> : null}
            {view !== "changes" ? <th scope="col">Errores</th> : null}
          </tr>
        </thead>
        <tbody>
          {points.map(({ label, changes, errors }, index) => (
            <tr key={`${label}-${index}`}>
              <th scope="row">{label}</th>
              {view !== "errors" ? <td>{changes ?? "Sin datos"}</td> : null}
              {view !== "changes" ? <td>{errors ?? "Sin datos"}</td> : null}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
