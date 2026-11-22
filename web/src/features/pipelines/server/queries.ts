import "server-only";

import { cache } from "react";

import { requireUser } from "@/server/auth/session";
import { readRuns } from "@/server/serving";

import type { RunStats } from "../domain";

/** Name shown for the only pipeline today (the daily red.cl sweep). */
const PIPELINE_NAMES: Record<string, string> = { redcl_daily_sweep: "Barrido diario de recorridos" };

export type RunRow = {
  id: string;
  pipelineName: string;
  status: string;
  trigger: string;
  startedAt: Date;
  finishedAt: Date | null;
  stats: Partial<RunStats>;
  error: string | null;
};

/** Newest first, from serving/runs.json (closed by the daily orchestration). */
export async function listRecentRuns(limit = 30): Promise<RunRow[]> {
  await requireUser();
  const runs = await readRuns();
  return runs.slice(0, limit).map((run) => ({
    id: run.id,
    pipelineName: PIPELINE_NAMES[run.pipeline] ?? run.pipeline,
    status: run.status,
    trigger: run.trigger,
    startedAt: new Date(run.startedAt),
    finishedAt: run.finishedAt ? new Date(run.finishedAt) : null,
    stats: run.stats as Partial<RunStats>,
    error: run.error,
  }));
}

export type OverviewStats = {
  recentRuns: RunRow[];
  routesListed: number | null;
  changesLast30Days: number;
  errorsLast30Days: number;
};

export const getOverviewStats = cache(async (): Promise<OverviewStats> => {
  await requireUser(); // request-time: must precede `new Date()`
  const now = new Date();
  const runs = await listRecentRuns(60);
  const since = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const recent = runs.filter((run) => run.startedAt >= since);
  const sum = (pick: (s: Partial<RunStats>) => number | undefined) =>
    recent.reduce((total, run) => total + (pick(run.stats) ?? 0), 0);
  return {
    recentRuns: runs.slice(0, 12),
    routesListed: runs[0]?.stats.routesListed ?? null,
    changesLast30Days: sum((s) => (s.new ?? 0) + (s.changed ?? 0)),
    errorsLast30Days: sum((s) => (s.fetchErrors ?? 0) + (s.contractErrors ?? 0)),
  };
});

