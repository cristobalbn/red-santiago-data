import { Clock, CloudCog, Coins, Inbox } from "lucide-react";

import { Panel } from "@/components/dashboard/panel";
import { StatTile } from "@/components/dashboard/stat-tile";
import { StatusPill, type StatusTone } from "@/components/dashboard/status-pill";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime, formatNumber } from "@/lib/format";

import { getMonitoringSnapshot } from "../server/queries";
import { RunDurationChart } from "./run-duration-chart";

const usd = new Intl.NumberFormat("es-CL", { style: "currency", currency: "USD", maximumFractionDigits: 3 });
const shortDate = new Intl.DateTimeFormat("es-CL", {
  timeZone: "America/Santiago",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

const GLUE_STATE: Record<string, StatusTone> = {
  SUCCEEDED: "positive",
  RUNNING: "progress",
  STARTING: "progress",
  FAILED: "critical",
  ERROR: "critical",
  TIMEOUT: "critical",
};

export async function MonitoringOverview() {
  const { queue, dlq, glueRuns, runs, awsError } = await getMonitoringSnapshot();
  const lastGlue = glueRuns?.[0];
  const glueCost = glueRuns?.reduce((total, run) => total + run.costUsd, 0) ?? null;
  const points = runs
    .filter((run) => run.finishedAt)
    .reverse()
    .map((run) => ({
      label: shortDate.format(run.startedAt),
      minutes: ((run.finishedAt as Date).getTime() - run.startedAt.getTime()) / 60000,
      errors: (run.stats.fetchErrors ?? 0) + (run.stats.contractErrors ?? 0),
    }));

  return (
    <>
      {awsError ? (
        <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          No se pudieron leer algunas señales de AWS. Revisa las credenciales.
        </p>
      ) : null}

      <dl aria-label="Señales en vivo" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          surface="board"
          icon={Inbox}
          label="Mensajes en DLQ"
          hint="Recorridos que fallaron 3 veces"
          value={dlq ? formatNumber(dlq.visible) : "—"}
          alert={(dlq?.visible ?? 0) > 0}
        />
        <StatTile
          icon={Clock}
          label="Cola de ingesta"
          hint="Pendientes · en proceso"
          value={queue ? `${formatNumber(queue.visible)} · ${formatNumber(queue.inFlight)}` : "—"}
        />
        <StatTile
          icon={CloudCog}
          label="Último job de Glue"
          hint={lastGlue?.startedAt ? formatDateTime(lastGlue.startedAt) : "Sin ejecuciones"}
          value={lastGlue ? `${lastGlue.executionSeconds} s` : "—"}
          alert={lastGlue ? GLUE_STATE[lastGlue.state] === "critical" : false}
        />
        <StatTile
          icon={Coins}
          label="Costo Glue"
          hint={`Últimas ${glueRuns?.length ?? 0} ejecuciones (estimado)`}
          value={glueCost === null ? "—" : usd.format(glueCost)}
        />
      </dl>

      <Panel id="ingest-chart" title="Ingestas" description="Duración y recorridos con error por ejecución.">
        {points.length ? (
          <RunDurationChart points={points} />
        ) : (
          <p className="text-sm text-muted-foreground">Aún no hay ingestas terminadas.</p>
        )}
      </Panel>

      <Panel
        id="glue-jobs"
        flush
        title="Jobs de Glue (bronze → silver)"
        description="Últimas ejecuciones con su costo estimado (2 DPU, Flex)."
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Inicio</TableHead>
              <TableHead>Estado</TableHead>
              <TableHead className="text-right">Duración</TableHead>
              <TableHead className="text-right">DPU-segundos</TableHead>
              <TableHead className="text-right">Costo</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(glueRuns ?? []).map((run) => (
              <TableRow key={run.id}>
                <TableCell className="whitespace-nowrap">{run.startedAt ? formatDateTime(run.startedAt) : "—"}</TableCell>
                <TableCell title={run.error ?? undefined}>
                  <StatusPill tone={GLUE_STATE[run.state] ?? "neutral"}>{run.state}</StatusPill>
                </TableCell>
                <TableCell className="text-right tabular-nums">{run.executionSeconds} s</TableCell>
                <TableCell className="text-right tabular-nums">{formatNumber(run.dpuSeconds)}</TableCell>
                <TableCell className="text-right tabular-nums">{usd.format(run.costUsd)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Panel>
    </>
  );
}
