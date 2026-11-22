import { ShieldCheck } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime, formatNumber } from "@/lib/format";

import { getLatestQuality, getQualityTrend } from "../server/queries";
import { QualityTrendChart } from "./quality-trend-chart";

const STATUS: Record<string, { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
  pass: { label: "OK", variant: "default" },
  warn: { label: "Advertencia", variant: "secondary" },
  fail: { label: "Falla", variant: "destructive" },
  error: { label: "Error", variant: "destructive" },
  skipped: { label: "Omitida", variant: "outline" },
};

const percent = new Intl.NumberFormat("es-CL", { style: "percent", maximumFractionDigits: 1 });
const shortDate = new Intl.DateTimeFormat("es-CL", {
  timeZone: "America/Santiago",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

export async function QualityOverview() {
  const [latest, trend] = await Promise.all([getLatestQuality(), getQualityTrend()]);

  if (!latest) {
    return (
      <EmptyState
        icon={ShieldCheck}
        title="Sin resultados de calidad"
        description="Ejecuta «make gold-build» y luego sincroniza para ver los tests de dbt."
      />
    );
  }

  const { summary } = latest;
  const kpis = [
    { title: "Cumplimiento", value: percent.format(summary.compliance) },
    { title: "Reglas evaluadas", value: formatNumber(summary.total) },
    { title: "Advertencias", value: formatNumber(summary.warnings) },
    { title: "Fallas", value: formatNumber(summary.failed) },
  ];

  return (
    <>
      <section aria-label="Resumen de calidad" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((kpi) => (
          <Card key={kpi.title}>
            <CardHeader>
              <CardDescription>Última evaluación · {formatDateTime(latest.checkedAt)}</CardDescription>
              <CardTitle>{kpi.title}</CardTitle>
            </CardHeader>
            <CardContent className="text-3xl font-semibold tabular-nums">{kpi.value}</CardContent>
          </Card>
        ))}
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Tendencia</CardTitle>
          <CardDescription>Porcentaje de reglas cumplidas por ejecución de dbt.</CardDescription>
        </CardHeader>
        <CardContent>
          <QualityTrendChart
            points={trend.map((point) => ({
              label: shortDate.format(point.checkedAt),
              compliance: point.total ? point.passed / point.total : 0,
              failed: point.failed,
            }))}
          />
        </CardContent>
      </Card>

      <div className="rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Dataset</TableHead>
              <TableHead>Regla</TableHead>
              <TableHead>Columna</TableHead>
              <TableHead>Severidad</TableHead>
              <TableHead>Estado</TableHead>
              <TableHead className="text-right">Filas con falla</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {latest.results.map((result) => {
              const status = STATUS[result.status] ?? STATUS.skipped;
              return (
                <TableRow key={result.id}>
                  <TableCell className="font-mono text-xs">{result.dataset}</TableCell>
                  <TableCell title={result.testName}>{result.rule}</TableCell>
                  <TableCell className="font-mono text-xs">{result.columnName ?? "—"}</TableCell>
                  <TableCell>{result.severity}</TableCell>
                  <TableCell>
                    <Badge variant={status.variant}>{status.label}</Badge>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{formatNumber(result.failingRows)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
