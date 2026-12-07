"use client";

import { ArrowLeftRight, Building2, Scale } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";

import { EChart, type EChartOption } from "@/components/charts/echart";
import { categoryAxis, chartAnimation, chartLegend, chartTooltip, valueAxis } from "@/components/charts/theme";
import { useChartTheme } from "@/components/charts/use-chart-theme";
import { MaybeLink } from "@/components/maybe-link";
import { Panel } from "@/components/dashboard/panel";
import { Segmented } from "@/components/dashboard/segmented";
import { SourceBadge } from "@/components/dashboard/source-badge";
import { EmptyState } from "@/components/empty-state";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

import type { CompareMode, ComparisonMetricRow } from "../compare";
import { DAY_TYPES, type DayType } from "../domain";
import type { NetworkComparison as NetworkComparisonData } from "../server/queries";
import { RouteSign } from "./route-sign";

const MODES = [
  { id: "comunas", label: "Comunas" },
  { id: "operators", label: "Operadores" },
] as const;

function ComparisonBarChart({
  labelA,
  labelB,
  rows,
}: {
  labelA: string;
  labelB: string;
  rows: ComparisonMetricRow[];
}) {
  const t = useChartTheme();
  const numericRows = useMemo(
    () =>
      rows.filter(
        (r) =>
          typeof r.valueA === "number" &&
          typeof r.valueB === "number" &&
          r.id !== "totalKm" &&
          r.id !== "avgServiceHours" &&
          r.id !== "avgDirectionKm",
      ),
    [rows],
  );

  const option = useMemo<EChartOption>(
    () => ({
      ...chartAnimation,
      grid: { left: 40, right: 16, top: 36, bottom: 28 },
      legend: chartLegend(t),
      tooltip: chartTooltip({ axisPointer: { type: "shadow" } }),
      xAxis: { ...categoryAxis(t), data: numericRows.map((r) => r.label) },
      yAxis: { ...valueAxis(t), minInterval: 1 },
      series: [
        {
          name: labelA,
          type: "bar",
          barMaxWidth: 24,
          data: numericRows.map((r) => r.valueA as number),
          itemStyle: { color: t.ink, borderRadius: [4, 4, 0, 0] },
        },
        {
          name: labelB,
          type: "bar",
          barMaxWidth: 24,
          data: numericRows.map((r) => r.valueB as number),
          itemStyle: { color: t.signal, borderRadius: [4, 4, 0, 0] },
        },
      ],
    }),
    [labelA, labelB, numericRows, t],
  );

  if (numericRows.length === 0) {
    return <p className="text-sm text-muted-foreground">No hay indicadores numéricos disponibles para graficar.</p>;
  }

  return <EChart option={option} className="h-72 w-full" ariaLabel={`Comparación de indicadores entre ${labelA} y ${labelB}`} />;
}

function ServiceHoursComparisonChart({
  labelA,
  labelB,
  hoursA,
  hoursB,
}: {
  labelA: string;
  labelB: string;
  hoursA: Partial<Record<DayType, number[]>>;
  hoursB: Partial<Record<DayType, number[]>>;
}) {
  const t = useChartTheme();
  const availableDays = DAY_TYPES.filter(({ id }) => hoursA[id]?.length || hoursB[id]?.length);
  const [selectedDay, setSelectedDay] = useState<DayType>(availableDays[0]?.id ?? "weekday");
  const day = availableDays.some((d) => d.id === selectedDay) ? selectedDay : availableDays[0]?.id ?? "weekday";

  const option = useMemo<EChartOption>(
    () => ({
      ...chartAnimation,
      grid: { left: 36, right: 12, top: 36, bottom: 24 },
      legend: chartLegend(t),
      tooltip: chartTooltip({ valueFormatter: (value: unknown) => `${value} recorridos` }),
      xAxis: {
        ...categoryAxis(t),
        boundaryGap: false,
        data: Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, "0")}:00`),
      },
      yAxis: { ...valueAxis(t), minInterval: 1 },
      series: [
        hoursA[day]
          ? {
            name: labelA,
            type: "line",
            smooth: 0.25,
            symbol: "none",
            data: hoursA[day],
            lineStyle: { width: 2.25, color: t.ink },
            itemStyle: { color: t.ink },
          }
          : null,
        hoursB[day]
          ? {
            name: labelB,
            type: "line",
            smooth: 0.25,
            symbol: "none",
            data: hoursB[day],
            lineStyle: { width: 2.25, color: t.signal },
            itemStyle: { color: t.signal },
          }
          : null,
      ].filter((s): s is NonNullable<typeof s> => s !== null),
    }),
    [day, hoursA, hoursB, labelA, labelB, t],
  );

  if (availableDays.length === 0) {
    return <p className="text-sm text-muted-foreground">No hay horarios publicados para comparar en esta selección.</p>;
  }

  return (
    <div className="flex flex-col gap-3">
      <Segmented label="Tipo de día" options={availableDays} value={day} onChange={setSelectedDay} />
      <EChart option={option} className="h-72 w-full" ariaLabel={`Recorridos en servicio por hora: ${labelA} vs ${labelB}`} />
    </div>
  );
}

export function NetworkComparisonView({ data, canOpenRoutes }: { data: NetworkComparisonData; canOpenRoutes: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();

  const candidates = data.mode === "operators" ? data.availableOperators : data.availableComunas;
  const entityLabel = data.mode === "operators" ? "operador" : "comuna";

  const updateParams = (patch: { mode?: CompareMode; a?: string | null; b?: string | null }) => {
    const params = new URLSearchParams(searchParams.toString());
    if (patch.mode !== undefined) {
      params.set("mode", patch.mode);
      params.delete("a");
      params.delete("b");
    }
    if (patch.a !== undefined) {
      if (patch.a) params.set("a", patch.a);
      else params.delete("a");
    }
    if (patch.b !== undefined) {
      if (patch.b) params.set("b", patch.b);
      else params.delete("b");
    }
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const hoursA = data.mode === "operators" ? (data.operatorA?.serviceByHour ?? {}) : (data.comunaA?.serviceByHour ?? {});
  const hoursB = data.mode === "operators" ? (data.operatorB?.serviceByHour ?? {}) : (data.comunaB?.serviceByHour ?? {});

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-surface lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <Segmented
            label="Dimensión a comparar"
            options={MODES}
            value={data.mode}
            onChange={(nextMode) => updateParams({ mode: nextMode })}
          />
          <SourceBadge source="real" />
        </div>
        {candidates.length >= 2 ? (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-center">
            <label className="min-w-0">
              <span className="sr-only">Primer {entityLabel}</span>
              <NativeSelect
                value={data.selectedA ?? ""}
                onChange={(e) => updateParams({ a: e.target.value })}
                className="h-9 w-full sm:w-52"
              >
                {candidates.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <span className="hidden text-muted-foreground sm:inline-flex" aria-hidden>
              <ArrowLeftRight className="size-4" />
            </span>
            <label className="min-w-0">
              <span className="sr-only">Segundo {entityLabel}</span>
              <NativeSelect
                value={data.selectedB ?? ""}
                onChange={(e) => updateParams({ b: e.target.value })}
                className="h-9 w-full sm:w-52"
              >
                {candidates.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </NativeSelect>
            </label>
          </div>
        ) : null}
      </div>

      {candidates.length < 2 || !data.selectedA || !data.selectedB ? (
        <EmptyState
          icon={data.mode === "operators" ? Building2 : Scale}
          title={
            candidates.length === 1
              ? `Solo hay ${data.mode === "operators" ? "un operador" : "una comuna"} en esta selección`
              : `No hay suficientes ${data.mode === "operators" ? "operadores" : "comunas"} para comparar`
          }
          description={
            data.mode === "operators"
              ? "Se necesitan al menos dos operadores en la publicación o alcance actual. Puedes cambiar a Comunas o limpiar los filtros."
              : "Se necesitan al menos dos comunas en la publicación o alcance actual. Prueba limpiando los filtros."
          }
        />
      ) : (
        <>
          <div className="grid gap-3 xl:grid-cols-2">
            <Panel
              id="compare-bars"
              title="Indicadores clave lado a lado"
              description={`Comparación directa con datos publicados de red.cl entre ${data.selectedA} y ${data.selectedB}.`}
              actions={<SourceBadge source="real" />}
            >
              <ComparisonBarChart labelA={data.selectedA} labelB={data.selectedB} rows={data.rows} />
            </Panel>
            <Panel
              id="compare-hours"
              title="Recorridos en servicio por hora"
              description="Distribución horaria según las ventanas publicadas para cada selección."
              actions={<SourceBadge source="real" />}
            >
              <ServiceHoursComparisonChart
                labelA={data.selectedA}
                labelB={data.selectedB}
                hoursA={hoursA}
                hoursB={hoursB}
              />
            </Panel>
          </div>

          <Panel
            id="compare-table"
            flush
            title="Tabla comparativa y definiciones"
            description="Cada fila muestra el cálculo real a partir de la publicación confirmada; «—» indica datos no disponibles."
            actions={<SourceBadge source="real" />}
          >
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Indicador</TableHead>
                  <TableHead className="text-right">{data.selectedA}</TableHead>
                  <TableHead className="text-right">{data.selectedB}</TableHead>
                  <TableHead className="text-right">Diferencia (A − B)</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.rows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="max-w-md whitespace-normal">
                      <div className="font-medium">{row.label}</div>
                      <div className="text-xs text-muted-foreground">{row.definition}</div>
                    </TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{row.formattedA}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{row.formattedB}</TableCell>
                    <TableCell className="text-right text-muted-foreground tabular-nums">{row.delta}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Panel>

          {data.mode === "comunas" ? (
            <Panel
              id="shared-routes"
              title="Recorridos que conectan ambas comunas"
              description={`Servicios publicados que pasan tanto por ${data.selectedA} como por ${data.selectedB}.`}
            >
              {data.sharedRoutes.length > 0 ? (
                <ul className="flex flex-wrap gap-2">
                  {data.sharedRoutes.map((route) => (
                    <li key={route.code}>
                      <MaybeLink
                        enabled={canOpenRoutes}
                        href={`/routes/${encodeURIComponent(route.code)}`}
                        className="inline-flex items-center gap-2 rounded-xl border bg-card px-2.5 py-1.5 text-xs shadow-surface transition-colors hover:border-foreground/25 focus-visible:outline-2 focus-visible:outline-ring"
                      >
                        <RouteSign code={route.code} color={route.color} size="sm" />
                        <span className="text-muted-foreground">{route.operator ?? "Sin operador"}</span>
                      </MaybeLink>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">
                  No hay recorridos publicados que pasen por ambas comunas dentro de este alcance.
                </p>
              )}
            </Panel>
          ) : null}
        </>
      )}
    </div>
  );
}
