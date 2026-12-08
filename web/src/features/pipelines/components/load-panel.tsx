import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LOAD_LABELS } from "@/features/quarantine/domain";
import { getLoadHistory, getOperatorStatus } from "@/features/quarantine/server/queries";
import { formatDateTime } from "@/lib/format";
import { PERMISSIONS } from "@/server/auth/permissions";
import { can } from "@/server/auth/session";

import { LoadForm } from "./load-form";

export async function LoadPanel() {
  if (!(await can(PERMISSIONS.runLoads))) return null;
  const [status, history] = await Promise.all([
    getOperatorStatus(PERMISSIONS.runLoads),
    getLoadHistory().then((document) => ({ loads: document?.loads ?? [] })).catch((error: unknown) => {
      console.error("Could not read load history", error);
      return null;
    }),
  ]);
  const nextFullAt = status.ok && status.nextFullAt ? new Date(status.nextFullAt) : null;
  const fullBlocked = nextFullAt !== null;
  return (
    <Card>
      <CardHeader><CardTitle>Cargas manuales</CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-5">
        <div className="flex flex-col gap-1 text-sm text-muted-foreground" role="status">
          <p>{status.ok ? (status.busy ? "Hay una carga en curso." : "Operador disponible.") : status.message}</p>
          {status.ok && <p>{fullBlocked ? `Próximo barrido completo permitido desde el ${formatDateTime(nextFullAt)}.` : "Barrido completo habilitado."}</p>}
        </div>
        <LoadForm disabled={!status.ok || status.busy} fullBlocked={fullBlocked} />
        <div className="border-t pt-4">
          <h2 className="font-semibold">Cargas recientes</h2>
          {!history ? <p role="alert">No se pudo leer el historial de cargas.</p> : history.loads.length ? (
            <ul className="divide-y">
              {history.loads.map((load) => (
                <li key={load.id} className="flex flex-col gap-1 py-3 text-sm">
                  <p className="font-medium">{LOAD_LABELS[load.type]}{load.codes.length > 0 && ` · ${load.codes.join(", ")}`}</p>
                  <p className="break-words">{load.reason}</p>
                  <p className="break-words text-muted-foreground">{load.actor} · {formatDateTime(new Date(load.requestedAt))}</p>
                  {load.runId && <p className="break-all text-muted-foreground">Ejecución {load.runId}</p>}
                </li>
              ))}
            </ul>
          ) : <p className="mt-2 text-sm text-muted-foreground">Aún no hay cargas registradas.</p>}
        </div>
      </CardContent>
    </Card>
  );
}
