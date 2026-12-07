import { Panel } from "@/components/dashboard/panel";
import { formatDateTime, formatNumber } from "@/lib/format";

import { runOutcome } from "../domain";
import { getPipelineOperations, type RunDiagnosis } from "../server/operations";
import { RunStatusBadge } from "./run-status-badge";

function Diagnosis({ diagnosis }: { diagnosis: RunDiagnosis }) {
  const { run, silver, gold } = diagnosis;
  const routes = run.stats.failedRoutes;

  return (
    <details className="border-b py-2.5 last:border-b-0">
      <summary className="flex cursor-pointer flex-wrap items-center gap-3 rounded-sm text-sm">
        <span className="font-medium">{formatDateTime(run.startedAt)}</span>
        <RunStatusBadge status={runOutcome(run)} />
      </summary>
      <dl className="mt-3 grid gap-x-3 gap-y-2 text-sm sm:grid-cols-[11rem_minmax(0,1fr)]">
        <dt className="text-muted-foreground">Ejecución</dt>
        <dd className="font-mono break-all">{run.id}</dd>

        {run.error ? (
          <>
            <dt className="text-muted-foreground">Error del barrido</dt>
            <dd>{run.error}</dd>
          </>
        ) : null}

        <dt className="text-muted-foreground">Recorridos sin guardar</dt>
        <dd>
          {!routes ? "No informado" : routes.length === 0 ? "Ninguno" : (
            <ul className="space-y-1">
              {routes.map((route) => (
                <li key={route.code}>
                  <span className="font-mono">{route.code}</span> · {route.status}
                  {route.detail ? ` · ${route.detail}` : null}
                </li>
              ))}
            </ul>
          )}
        </dd>

        <dt className="text-muted-foreground">Silver (Glue)</dt>
        <dd>
          {silver === null ? "No se pudo leer" : silver.length === 0 ? "Sin ejecución asociada" : (
            <ul className="space-y-1">
              {silver.map((attempt, index) => (
                <li key={attempt.id}>
                  {index > 0 ? "Reintento · " : null}
                  <span className="font-mono break-all">{attempt.id}</span> · {attempt.state}
                  {attempt.error ? ` · ${attempt.error}` : null}
                </li>
              ))}
            </ul>
          )}
        </dd>

        <dt className="text-muted-foreground">Gold (dbt)</dt>
        <dd>
          {gold === null ? "No se pudo leer" : gold.length === 0 ? "Sin resultados asociados" : (
            <ul className="space-y-1">
              {gold.map((evaluation) => (
                <li key={evaluation.invocationId}>
                  <span className="font-mono break-all">{evaluation.invocationId}</span> ·{" "}
                  {formatNumber(evaluation.failed)} fallas de {formatNumber(evaluation.total)} pruebas
                  {evaluation.errors.map((error) => (
                    <p key={error} className="text-muted-foreground">{error}</p>
                  ))}
                </li>
              ))}
            </ul>
          )}
        </dd>
      </dl>
    </details>
  );
}

export async function RunDiagnostics() {
  const { diagnoses, canDiagnose } = await getPipelineOperations();
  if (diagnoses.length === 0) return null;
  const access = canDiagnose
    ? "Los registros completos están en CloudWatch y no se consultan desde la aplicación."
    : "Los mensajes de error requieren la vista de Monitoreo.";

  return (
    <Panel
      id="run-diagnostics"
      title="Diagnóstico por ejecución"
      description={`Errores y reintentos de los últimos barridos. ${access}`}
    >
      {diagnoses.map((diagnosis) => (
        <Diagnosis key={diagnosis.run.id} diagnosis={diagnosis} />
      ))}
    </Panel>
  );
}
