import { Panel } from "@/components/dashboard/panel";
import { StatusPill, type StatusTone } from "@/components/dashboard/status-pill";
import { formatDateTime } from "@/lib/format";

import type { Freshness, PlatformHealth } from "../server/health";
import type { MonitoringSnapshot } from "../server/queries";

type Signal = { name: string; label: string; tone: StatusTone; detail: string };

type Health = "ok" | "partial" | "down";
const HEALTH: Record<Health, { label: string; tone: StatusTone }> = {
  ok: { label: "Responde", tone: "positive" },
  partial: { label: "Respuesta parcial", tone: "caution" },
  down: { label: "No responde", tone: "critical" },
};

const FRESHNESS: Record<Freshness["state"], { label: string; tone: StatusTone }> = {
  current: { label: "Al día", tone: "positive" },
  stale: { label: "Desactualizado", tone: "caution" },
  dated: { label: "Según cambios", tone: "neutral" },
  missing: { label: "Sin publicación", tone: "neutral" },
  unreadable: { label: "Desconocido", tone: "neutral" },
};

function dependency(name: string, health: Health, detail: string): Signal {
  return { name, detail, ...HEALTH[health] };
}

function freshness(name: string, value: Freshness, detail: string): Signal {
  const when = "at" in value ? ` Última: ${formatDateTime(value.at)}.` : "";
  return { name, detail: `${detail}${when}`, ...FRESHNESS[value.state] };
}

function SignalList({ signals }: { signals: Signal[] }) {
  return (
    <ul className="flex flex-col divide-y">
      {signals.map((signal) => (
        <li key={signal.name} aria-label={signal.name} className="flex flex-col gap-1 py-2.5 first:pt-0 last:pb-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium">{signal.name}</span>
            <StatusPill tone={signal.tone}>{signal.label}</StatusPill>
          </div>
          <p className="text-xs text-muted-foreground">{signal.detail}</p>
        </li>
      ))}
    </ul>
  );
}

export function PlatformHealthPanels({ snapshot, health }: { snapshot: MonitoringSnapshot; health: PlatformHealth }) {
  const queues = [snapshot.queue, snapshot.dlq].filter(Boolean).length;

  return (
    <div className="grid gap-3 lg:grid-cols-3">
      <Panel id="app-availability" title="Disponibilidad de la aplicación" description="Solo esta petición.">
        <SignalList
          signals={[{
            name: "Aplicación web",
            label: "Respondió",
            tone: "positive",
            detail: "Esta página se generó ahora. No hay medición histórica de disponibilidad.",
          }]}
        />
      </Panel>
      <Panel id="dependency-health" title="Salud de dependencias" description="Lecturas hechas al cargar la página.">
        <SignalList
          signals={[
            dependency("PostgreSQL", "ok", "Validó esta sesión."),
            dependency("S3 (data lake)", health.lake, "Historial, red publicada y resultados de calidad."),
            dependency("SQS", queues === 2 ? "ok" : queues === 1 ? "partial" : "down", "Cola de ingesta y DLQ."),
            dependency("Glue", snapshot.glueRuns ? "ok" : "down", "Historial del job Silver."),
          ]}
        />
      </Panel>
      <Panel id="data-freshness" title="Frescura de datos" description="Independiente de que los servicios respondan.">
        <SignalList
          signals={[
            freshness("Barrido de recorridos", health.sweeps, "Diario."),
            freshness("Red publicada", health.network, "Diaria."),
            freshness("Evaluación de calidad", health.quality, "Solo cuando hay cambios."),
          ]}
        />
      </Panel>
    </div>
  );
}
