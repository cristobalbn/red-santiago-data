import { AlertTriangle, ListChecks, ShieldCheck, XCircle } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { Panel } from "@/components/dashboard/panel";
import { StatTile } from "@/components/dashboard/stat-tile";
import { StatusPill, type StatusTone } from "@/components/dashboard/status-pill";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime, formatNumber } from "@/lib/format";

import { getLatestQuality, getQualityTrend } from "../server/queries";
import { QualityTrendChart } from "./quality-trend-chart";

const STATUS: Record<string, { label: string; tone: StatusTone }> = {
  pass: { label: "OK", tone: "positive" },
  warn: { label: "Advertencia", tone: "caution" },
  fail: { label: "Falla", tone: "critical" },
  error: { label: "Error", tone: "critical" },
  skipped: { label: "Omitida", tone: "neutral" },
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
        description="Aparecerán cuando el pipeline diario construya Gold con dbt por primera vez."
      />
    );
  }

  const { summary } = latest;
  const evaluated = `Última evaluación · ${formatDateTime(latest.checkedAt)}`;

  return (
    <>
      <dl aria-label="Resumen de calidad" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          surface="board"
          icon={ShieldCheck}
          label="Cumplimiento"
          value={percent.format(summary.compliance)}
          hint={evaluated}
        />
        <StatTile icon={ListChecks} label="Reglas evaluadas" value={formatNumber(summary.total)} hint={evaluated} />
        <StatTile
          icon={AlertTriangle}
          label="Advertencias"
          value={formatNumber(summary.warnings)}
          hint={evaluated}
        />
        <StatTile
          icon={XCircle}
          label="Fallas"
          value={formatNumber(summary.failed)}
          hint={evaluated}
          alert={summary.failed > 0}
        />
      </dl>

      <Panel id="quality-trend" title="Tendencia" description="Porcentaje de reglas cumplidas por ejecución de dbt.">
        <QualityTrendChart
          points={trend.map((point) => ({
            label: shortDate.format(point.checkedAt),
            compliance: point.total ? point.passed / point.total : 0,
            failed: point.failed,
          }))}
        />
      </Panel>

      <Panel id="quality-rules" flush title="Reglas" description="Resultado de cada test en la última evaluación.">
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
                <TableRow key={result.testId}>
                  <TableCell className="font-mono text-xs">{result.dataset}</TableCell>
                  <TableCell title={result.testName}>{result.rule}</TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">{result.columnName ?? "—"}</TableCell>
                  <TableCell className="text-muted-foreground">{result.severity}</TableCell>
                  <TableCell>
                    <StatusPill tone={status.tone}>{status.label}</StatusPill>
                  </TableCell>
                  <TableCell
                    className={result.failingRows > 0 ? "text-right font-medium text-destructive tabular-nums" : "text-right tabular-nums"}
                  >
                    {formatNumber(result.failingRows)}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Panel>
    </>
  );
}
