import { Workflow } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime, formatDuration, formatNumber } from "@/lib/format";

import { listRecentRuns } from "../server/queries";
import { RunStatusBadge } from "./run-status-badge";

export async function RunsTable() {
  const runs = await listRecentRuns();

  if (runs.length === 0) {
    return (
      <EmptyState
        icon={Workflow}
        title="Aún no hay ejecuciones importadas"
        description="Usa «Sincronizar ejecuciones» para traer el historial desde el data lake."
      />
    );
  }

  return (
    <div className="rounded-xl border">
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
                    <span className="ml-2 text-xs text-muted-foreground">(manual)</span>
                  ) : null}
                </TableCell>
                <TableCell>{run.pipelineName}</TableCell>
                <TableCell>
                  <RunStatusBadge status={run.status} />
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatNumber(s.routesProcessed ?? 0)} / {formatNumber(s.routesEnqueued ?? 0)}
                </TableCell>
                <TableCell className="text-right tabular-nums">{formatNumber(s.new ?? 0)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatNumber(s.changed ?? 0)}</TableCell>
                <TableCell
                  className={errors > 0 ? "text-right tabular-nums text-destructive" : "text-right tabular-nums"}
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
    </div>
  );
}
