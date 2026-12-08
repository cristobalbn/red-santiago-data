import "server-only";

import { VIEW_PERMISSIONS } from "@/server/auth/permissions";
import { requireView } from "@/server/auth/session";
import { readRuns, type ServingRun } from "@/server/serving";

import type { RunStats } from "../domain";
import { canSeeDiagnostics, redactRun } from "./diagnostics";

/** Name shown for the only pipeline today (the daily red.cl sweep). */
const PIPELINE_NAMES: Record<string, string> = { redcl_daily_sweep: "Barrido diario de recorridos" };

export type RunRow = {
  id: string;
  pipeline: string;
  pipelineName: string;
  status: string;
  trigger: string;
  scope?: ServingRun["scope"];
  startedAt: Date;
  finishedAt: Date | null;
  stats: Partial<RunStats>;
  error: string | null;
};

export function toRunRow(run: ServingRun): RunRow {
  return {
    id: run.id,
    pipeline: run.pipeline,
    pipelineName: PIPELINE_NAMES[run.pipeline] ?? run.pipeline,
    status: run.status,
    trigger: run.trigger,
    ...(run.scope && { scope: run.scope }),
    startedAt: new Date(run.startedAt),
    finishedAt: run.finishedAt ? new Date(run.finishedAt) : null,
    stats: run.stats as Partial<RunStats>,
    error: run.error,
  };
}

/** Newest first, from serving/runs.json (closed by the daily orchestration). */
export async function listRecentRuns(
  limit = 30,
  permission: typeof VIEW_PERMISSIONS.pipelines | typeof VIEW_PERMISSIONS.monitoring = VIEW_PERMISSIONS.pipelines,
): Promise<RunRow[]> {
  const user = await requireView(permission);
  const runs = await readRuns();
  const canDiagnose = canSeeDiagnostics(user);
  return runs.slice(0, limit).map((run) => redactRun(toRunRow(run), canDiagnose));
}

