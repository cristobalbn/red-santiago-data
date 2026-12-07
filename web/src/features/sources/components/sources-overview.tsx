import { Database } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { Panel } from "@/components/dashboard/panel";
import { StatusPill } from "@/components/dashboard/status-pill";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { isStale, runOutcome } from "@/features/pipelines/domain";
import { RunStatusBadge } from "@/features/pipelines/components/run-status-badge";
import { formatDateTime, formatDuration, formatNumber } from "@/lib/format";

import { describeNoProblems } from "../domain";
import { listSourcesOverview, type SourceOverview } from "../server/queries";

const PROBLEM_LABEL: Record<string, string> = {
  contract_error: "Contrato",
  fetch_error: "Descarga",
  no_data: "Sin datos publicados",
};

function SourceSection({ overview }: { overview: SourceOverview }) {
  const { source, lastRun, recentRuns, canDiagnose } = overview;
  const isOutdated = lastRun !== null && isStale(lastRun.finishedAt ?? lastRun.startedAt);
  const problems = lastRun?.stats.failedRoutes ?? [];
  const errorCount = problems.filter((p) => p.status !== "no_data").length;
  const isUnreadable = recentRuns === null;
  const noProblemsState = isUnreadable
    ? { isClean: false, message: "Estado desconocido: no se pudo leer el historial publicado." }
    : describeNoProblems(lastRun);

  return (
    <section aria-labelledby={`source-${source.key}`} className="flex flex-col gap-3">
      <div className="board-surface relative overflow-hidden rounded-2xl border border-board-line p-5 text-board-foreground sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <h2 id={`source-${source.key}`} className="text-xl font-semibold tracking-tight">
              {source.name}
            </h2>
            <p className="max-w-[60ch] text-sm text-board-muted">
              {source.description}
            </p>
          </div>
          <span className="inline-flex h-6 items-center gap-1.5 rounded-full border border-board-line bg-board-raised px-2.5 text-xs font-medium">
            <span
              aria-hidden
              className={source.isEnabled ? "status-dot-live size-1.5 rounded-full bg-signal text-signal" : "size-1.5 rounded-full bg-board-muted"}
            />
            {source.isEnabled ? "Habilitada" : "Deshabilitada"}
          </span>
        </div>
        <dl className="mt-6 grid gap-px overflow-hidden rounded-xl border border-board-line bg-board-line sm:grid-cols-2 lg:grid-cols-3">
          {[
            { term: "Endpoint base", detail: <span className="font-mono break-all">{source.baseUrl}</span> },
            { term: "Recursos", detail: <span className="font-mono">{source.endpoints.join(", ")}</span> },
            { term: "Ritmo máximo", detail: `1 llamada cada ${source.rateLimitSeconds} s` },
            { term: "Frecuencia", detail: source.schedule },
            { term: "Conector", detail: source.connector },
            { term: "Propietario", detail: source.owner ?? "Sin asignar" },
            { term: "Disponibilidad de la API", detail: "No se comprueba aparte; solo se ve el resultado de cada ingesta" },
            {
              term: "Última ingesta",
              detail: lastRun ? (
                // The board is dark in both themes, so its badges take the dark status colors.
                <span className="dark flex flex-wrap items-center gap-2">
                  {formatDateTime(lastRun.startedAt)} <RunStatusBadge status={runOutcome(lastRun)} />
                  {isOutdated ? <StatusPill tone="caution">Datos desactualizados</StatusPill> : null}
                </span>
              ) : isUnreadable ? (
                "Desconocida: no se pudo leer el historial publicado"
              ) : (
                "Desconocida: sin ejecuciones registradas"
              ),
            },
            {
              term: "Recorridos publicados",
              detail: lastRun?.stats.routesListed !== undefined ? formatNumber(lastRun.stats.routesListed) : "—",
            },
          ].map(({ term, detail }) => (
            <div key={term} className="flex min-w-0 flex-col gap-1.5 bg-board-raised/90 p-4">
              <dt className="text-xs text-board-muted">{term}</dt>
              <dd className="text-sm">{detail}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
        <Panel
          id={`problems-${source.key}`}
          flush={problems.length > 0}
          title="Recorridos con problemas"
          description={`Según la última ingesta. Las respuestas que no cumplen el contrato quedan en cuarentena en Bronze.${canDiagnose ? "" : " El detalle requiere la vista de Monitoreo."}`}
          actions={
            errorCount > 0 ? <StatusPill tone="critical">{formatNumber(errorCount)}</StatusPill> : null
          }
        >
          {problems.length === 0 ? (
            <p className="flex items-center gap-2 rounded-xl border bg-muted/35 px-3.5 py-3 text-sm text-muted-foreground">
              <span
                aria-hidden
                className={noProblemsState.isClean ? "size-1.5 rounded-full bg-positive" : "size-1.5 rounded-full bg-muted-foreground"}
              />
              {noProblemsState.message}
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Recorrido</TableHead>
                  <TableHead>Tipo</TableHead>
                  <TableHead>Detalle</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {problems.map((problem) => (
                  <TableRow key={problem.code}>
                    <TableCell className="font-mono font-medium">{problem.code}</TableCell>
                    <TableCell>
                      <StatusPill tone={problem.status === "no_data" ? "neutral" : "critical"}>{PROBLEM_LABEL[problem.status] ?? problem.status}</StatusPill>
                    </TableCell>
                    <TableCell className="whitespace-normal text-muted-foreground">{canDiagnose ? (problem.detail ?? "—") : "Restringido"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Panel>

        <Panel id={`history-${source.key}`} flush title="Historial de cargas" description="Últimas 10 ingestas de esta fuente.">
          {!recentRuns?.length ? (
            <p className="px-5 py-4 text-sm text-muted-foreground">
              {isUnreadable ? "No se pudo leer el historial publicado." : "No hay ejecuciones registradas para esta fuente."}
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Inicio</TableHead>
                  <TableHead>Estado</TableHead>
                  <TableHead className="text-right">Procesados</TableHead>
                  <TableHead className="text-right">Nuevos o cambiados</TableHead>
                  <TableHead className="text-right">Duración</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recentRuns.map((run) => (
                  <TableRow key={run.id}>
                    <TableCell className="whitespace-nowrap">{formatDateTime(run.startedAt)}</TableCell>
                    <TableCell>
                      <RunStatusBadge status={runOutcome(run)} />
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {run.stats.routesProcessed === undefined ? "—" : formatNumber(run.stats.routesProcessed)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {run.stats.new === undefined || run.stats.changed === undefined
                        ? "—"
                        : formatNumber(run.stats.new + run.stats.changed)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">
                      {formatDuration(run.startedAt, run.finishedAt)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Panel>
      </div>
    </section>
  );
}

export async function SourcesOverview() {
  const sources = await listSourcesOverview();
  if (sources.length === 0) {
    return (
      <EmptyState
        icon={Database}
        title="Sin fuentes registradas"
        description="No hay fuentes configuradas en la plataforma."
      />
    );
  }
  return sources.map((overview) => <SourceSection key={overview.source.key} overview={overview} />);
}
