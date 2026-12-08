import { Panel } from "@/components/dashboard/panel";
import { StatusPill, type StatusTone } from "@/components/dashboard/status-pill";
import { formatDateTime } from "@/lib/format";

import type { PhaseStatus } from "../phases";
import { getPipelineOperations } from "../server/operations";

const STATUS: Record<PhaseStatus, { label: string; tone: StatusTone }> = {
  success: { label: "Éxito", tone: "positive" },
  partial: { label: "Fallo parcial", tone: "caution" },
  failed: { label: "Fallo", tone: "critical" },
  running: { label: "En curso", tone: "progress" },
  stale: { label: "Dato obsoleto", tone: "caution" },
  unknown: { label: "Desconocido", tone: "neutral" },
  skipped: { label: "No requerida", tone: "neutral" },
};

/** The line that leaves a phase takes its state; it only moves next to a running one. */
function flowState(status: PhaseStatus, next: PhaseStatus | undefined) {
  if (status === "running" || next === "running") return "running";
  if (status === "success" || status === "skipped") return "lit";
  if (status === "partial" || status === "stale") return "caution";
  return status === "failed" ? "failed" : "unknown";
}

export async function PipelinePhases() {
  const { phases } = await getPipelineOperations();

  return (
    <Panel
      id="pipeline-phases"
      title="Fases del último barrido"
      description="Silver y Gold se relacionan con el barrido por horario: no comparten un identificador de ejecución."
    >
      <ol className="grid gap-5 xl:grid-cols-4 xl:gap-3">
        {phases.map((phase, index) => (
          <li key={phase.key} aria-label={phase.name} className="phase-step flex flex-col" data-flow={flowState(phase.status, phases[index + 1]?.status)} data-status={phase.status}>
            <span aria-hidden className="phase-rail">
              <span className="phase-node" />
              <span className="phase-link" />
            </span>
            <div className="flex flex-1 flex-col gap-2 rounded-xl border bg-muted/35 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-medium">{phase.name}</h3>
                <StatusPill tone={STATUS[phase.status].tone}>{STATUS[phase.status].label}</StatusPill>
              </div>
              <p className="text-sm text-muted-foreground">{phase.summary}</p>
              {phase.at ? (
                <p className="mt-auto text-xs text-muted-foreground">
                  <time dateTime={phase.at.toISOString()}>{formatDateTime(phase.at)}</time>
                </p>
              ) : null}
            </div>
          </li>
        ))}
      </ol>
    </Panel>
  );
}
