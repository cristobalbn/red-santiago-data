import { Workflow } from "lucide-react";

import { Panel } from "@/components/dashboard/panel";
import { EmptyState } from "@/components/empty-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime, formatDuration, formatNumber } from "@/lib/format";

import { runOutcome } from "../domain";
import { getPipelineOperations } from "../server/operations";
import { RunStatusBadge } from "./run-status-badge";

export async function RunsTable() {
  const { runs, buildOrigin } = await getPipelineOperations();

  if (runs === null) {
    return (
      <EmptyState
        icon={Workflow}
        title="Historial no disponible"
        description="No se pudo leer el historial publicado; no se sabe qué ejecuciones hubo."
      />
    );
  }

  if (runs.length === 0) {
    return (
      <EmptyState
        icon={Workflow}
        title="Aún no hay ejecuciones"
        description="El barrido corre todos los días a las 04:00; su resultado aparecerá aquí."
      />
    );
  }

  return (
    <Panel
      id="runs-history"
      flush
      title="Historial de ejecuciones"
      description={`${formatNumber(runs.length)} ejecuciones, de la más reciente a la más antigua.`}
    >
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Inicio</TableHead>
            <TableHead>Pipeline</TableHead>
            <TableHead>Estado</TableHead>
            <TableHead className="text-right">Recorridos</TableHead>
            <TableHead className="text-right">Nuevos</TableHead>
            <TableHead className="text-right">Cambiados</TableHead>
            <TableHead className="text-right">Errores</TableHead>
            <TableHead className="text-right">Duración</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {runs.map((run) => {
            const s = run.stats;
            const errors = (s.fetchErrors ?? 0) + (s.contractErrors ?? 0);
            return (
              <TableRow key={run.id}>
                <TableCell className="whitespace-nowrap">
                  {formatDateTime(run.startedAt)}
                  {run.trigger === "manual" ? (
                    <span className="ml-2 rounded-md border px-1.5 py-0.5 text-[0.6875rem] text-muted-foreground">manual</span>
                  ) : null}
                  {buildOrigin.kind === "sweep" && buildOrigin.runId === run.id ? (
                    <span className="ml-2 rounded-md border px-1.5 py-0.5 text-[0.6875rem] text-muted-foreground">originó la última reconstrucción</span>
                  ) : null}
                </TableCell>
                <TableCell className="font-medium">{run.pipelineName}</TableCell>
                <TableCell>
                  <RunStatusBadge status={runOutcome(run)} />
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatNumber(s.routesProcessed ?? 0)} / {formatNumber(s.routesEnqueued ?? 0)}
                </TableCell>
                <TableCell className="text-right tabular-nums">{formatNumber(s.new ?? 0)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatNumber(s.changed ?? 0)}</TableCell>
                <TableCell
                  className={errors > 0 ? "text-right font-medium text-destructive tabular-nums" : "text-right text-muted-foreground tabular-nums"}
                  title={run.error ?? undefined}
                >
                  {formatNumber(errors)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatDuration(run.startedAt, run.finishedAt)}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </Panel>
  );
}
