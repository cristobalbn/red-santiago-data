import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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

const GLUE_STATE: Record<string, "default" | "secondary" | "destructive"> = {
  SUCCEEDED: "default",
  RUNNING: "secondary",
  STARTING: "secondary",
  FAILED: "destructive",
  ERROR: "destructive",
  TIMEOUT: "destructive",
};

function Kpi({ title, description, value, alert }: { title: string; description: string; value: string; alert?: boolean }) {
  return (
    <Card>
      <CardHeader>
        <CardDescription>{description}</CardDescription>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className={alert ? "text-3xl font-semibold tabular-nums text-destructive" : "text-3xl font-semibold tabular-nums"}>
        {value}
      </CardContent>
    </Card>
  );
}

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
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
          No se pudieron leer algunas señales de AWS. Revisa las credenciales.
        </p>
      ) : null}

      <section aria-label="Señales en vivo" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          title="Mensajes en DLQ"
          description="Recorridos que fallaron 3 veces"
          value={dlq ? formatNumber(dlq.visible) : "—"}
          alert={(dlq?.visible ?? 0) > 0}
        />
        <Kpi
          title="Cola de ingesta"
          description="Pendientes · en proceso"
          value={queue ? `${formatNumber(queue.visible)} · ${formatNumber(queue.inFlight)}` : "—"}
        />
        <Kpi
          title="Último job de Glue"
          description={lastGlue?.startedAt ? formatDateTime(lastGlue.startedAt) : "Sin ejecuciones"}
          value={lastGlue ? `${lastGlue.executionSeconds} s` : "—"}
          alert={lastGlue ? GLUE_STATE[lastGlue.state] === "destructive" : false}
        />
        <Kpi
          title="Costo Glue"
          description={`Últimas ${glueRuns?.length ?? 0} ejecuciones (estimado)`}
          value={glueCost === null ? "—" : usd.format(glueCost)}
        />
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Ingestas</CardTitle>
          <CardDescription>Duración y recorridos con error por ejecución.</CardDescription>
        </CardHeader>
        <CardContent>
          {points.length ? (
            <RunDurationChart points={points} />
          ) : (
            <p className="text-sm text-muted-foreground">Aún no hay ingestas terminadas.</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Jobs de Glue (bronze → silver)</CardTitle>
          <CardDescription>Últimas ejecuciones con su costo estimado (2 DPU, Flex).</CardDescription>
        </CardHeader>
        <CardContent>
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
                    <Badge variant={GLUE_STATE[run.state] ?? "secondary"}>{run.state}</Badge>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{run.executionSeconds} s</TableCell>
                  <TableCell className="text-right tabular-nums">{formatNumber(run.dpuSeconds)}</TableCell>
                  <TableCell className="text-right tabular-nums">{usd.format(run.costUsd)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </>
  );
}
