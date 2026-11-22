import { Database } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { RunStatusBadge } from "@/features/pipelines/components/run-status-badge";
import { formatDateTime, formatDuration, formatNumber } from "@/lib/format";

import { listSourcesOverview, type SourceOverview } from "../server/queries";

const PROBLEM_LABEL: Record<string, string> = {
  contract_error: "Contrato",
  fetch_error: "Descarga",
};

type SourceConfig = { rateLimitSeconds?: number; endpoints?: string[] };

function asConfig(value: unknown): SourceConfig {
  return value && typeof value === "object" ? (value as SourceConfig) : {};
}

function SourceSection({ overview }: { overview: SourceOverview }) {
  const { source, lastRun, recentRuns } = overview;
  const config = asConfig(source.config);
  const problems = lastRun?.stats.failedRoutes ?? [];

  return (
    <section aria-labelledby={`source-${source.key}`} className="space-y-4">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle id={`source-${source.key}`}>{source.name}</CardTitle>
            <Badge variant={source.isEnabled ? "default" : "outline"}>
              {source.isEnabled ? "Activa" : "Deshabilitada"}
            </Badge>
          </div>
          <CardDescription>API REST pública, sin autenticación. Consumo respetuoso y sin paralelismo.</CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
            <dt className="text-muted-foreground">Endpoint base</dt>
            <dd className="font-mono break-all">{source.baseUrl ?? "—"}</dd>
            <dt className="text-muted-foreground">Recursos</dt>
            <dd className="font-mono">{config.endpoints?.join(", ") ?? "—"}</dd>
            <dt className="text-muted-foreground">Ritmo máximo</dt>
            <dd>1 llamada cada {config.rateLimitSeconds ?? "?"} s</dd>
            <dt className="text-muted-foreground">Última ingesta</dt>
            <dd className="flex items-center gap-2">
              {lastRun ? (
                <>
                  {formatDateTime(lastRun.startedAt)} <RunStatusBadge status={lastRun.status} />
                </>
              ) : (
                "Sin ejecuciones"
              )}
            </dd>
            <dt className="text-muted-foreground">Recorridos publicados</dt>
            <dd>{lastRun?.stats.routesListed !== undefined ? formatNumber(lastRun.stats.routesListed) : "—"}</dd>
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Recorridos con problemas</CardTitle>
          <CardDescription>
            Según la última ingesta. Las respuestas que no cumplen el contrato quedan en cuarentena en Bronze.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {problems.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sin problemas en la última ingesta.</p>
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
                    <TableCell className="font-mono">{problem.code}</TableCell>
                    <TableCell>{PROBLEM_LABEL[problem.status] ?? problem.status}</TableCell>
                    <TableCell className="whitespace-normal text-muted-foreground">{problem.detail ?? "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Historial de cargas</CardTitle>
          <CardDescription>Últimas 10 ingestas de esta fuente.</CardDescription>
        </CardHeader>
        <CardContent>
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
                    <RunStatusBadge status={run.status} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatNumber(run.stats.routesProcessed ?? 0)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatNumber((run.stats.new ?? 0) + (run.stats.changed ?? 0))}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatDuration(run.startedAt, run.finishedAt)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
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
        description="Las fuentes se registran al sincronizar los datos por primera vez."
      />
    );
  }
  return sources.map((overview) => <SourceSection key={overview.source.id} overview={overview} />);
}
