import { Clock, CloudCog, Coins, Inbox } from "lucide-react";

import { Panel } from "@/components/dashboard/panel";
import { StatTile } from "@/components/dashboard/stat-tile";
import { StatusPill, type StatusTone } from "@/components/dashboard/status-pill";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime, formatNumber } from "@/lib/format";

import { getPlatformHealth } from "../server/health";
import { getMonitoringSnapshot } from "../server/queries";
import { PlatformHealthPanels } from "./platform-health";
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
  const [snapshot, health] = await Promise.all([getMonitoringSnapshot(), getPlatformHealth()]);
  const { queue, dlq, glueRuns, runs } = snapshot;
  const lastGlue = glueRuns?.[0];
  const glueCost = glueRuns?.reduce((total, run) => total + run.costUsd, 0) ?? null;
  const unavailable = "Lectura no disponible";
  const lastGlueHint = lastGlue
    ? (lastGlue.startedAt ? formatDateTime(lastGlue.startedAt) : "Inicio no disponible")
    : (glueRuns ? "Sin ejecuciones" : unavailable);
  const points = (runs ?? [])
    .filter((run) => run.finishedAt)
    .reverse()
    .map((run) => ({
      label: shortDate.format(run.startedAt),
      minutes: ((run.finishedAt as Date).getTime() - run.startedAt.getTime()) / 60000,
      errors: (run.stats.fetchErrors ?? 0) + (run.stats.contractErrors ?? 0),
    }));

  return (
    <>
      <PlatformHealthPanels snapshot={snapshot} health={health} />

      <dl aria-label="Señales en vivo" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          surface="board"
          icon={Inbox}
          label="Mensajes en DLQ"
          hint={dlq ? "Recorridos que fallaron 3 veces" : "No se pudo leer la DLQ."}
          value={dlq ? formatNumber(dlq.visible) : "—"}
          alert={(dlq?.visible ?? 0) > 0}
        />
        <StatTile
          icon={Clock}
          label="Cola de ingesta"
          hint={queue ? "Pendientes · en proceso" : "No se pudo leer la cola de ingesta."}
          value={queue ? `${formatNumber(queue.visible)} · ${formatNumber(queue.inFlight)}` : "—"}
        />
        <StatTile
          icon={CloudCog}
          label="Último job de Glue"
          hint={lastGlueHint}
          value={lastGlue ? `${lastGlue.executionSeconds} s` : "—"}
          alert={lastGlue ? GLUE_STATE[lastGlue.state] === "critical" : false}
        />
        <StatTile
          icon={Coins}
          label="Costo Glue"
          hint={glueRuns ? `Últimas ${glueRuns.length} ejecuciones (estimado)` : unavailable}
          value={glueCost === null ? "—" : usd.format(glueCost)}
        />
      </dl>

      <Panel id="ingest-chart" title="Ingestas" description="Duración y recorridos con error por ejecución.">
        {points.length ? (
          <RunDurationChart points={points} />
        ) : (
          <p className="text-sm text-muted-foreground">
            {runs === null ? "No se pudo leer el historial de ingestas." : "Aún no hay ingestas terminadas."}
          </p>
        )}
      </Panel>

      <Panel
        id="glue-jobs"
        flush={Boolean(glueRuns?.length)}
        title="Jobs de Glue (bronze → silver)"
        description="Últimas ejecuciones con su costo estimado (2 DPU, Flex)."
      >
        {glueRuns?.length ? (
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
              {glueRuns.map((run) => (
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
        ) : (
          <p className="text-sm text-muted-foreground">
            {glueRuns === null ? "No se pudo leer el historial de Glue." : "Aún no hay ejecuciones de Glue."}
          </p>
        )}
      </Panel>

      <p className="text-sm text-muted-foreground">
        Las alarmas del pipeline avisan por correo y su estado no se consulta aquí. Tampoco se miden en la aplicación el
        gasto total ni los costos de Athena y S3: revísalos en AWS Billing.
      </p>
    </>
  );
}
