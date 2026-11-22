import "server-only";

import { desc, eq } from "drizzle-orm";
import { connection } from "next/server";

import { db } from "@/server/db/client";
import { pipelineRuns, pipelines } from "@/server/db/schema";

import type { RunStats } from "../domain";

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

export async function listRecentRuns(
  limit = 30,
  filter: { dataSourceId?: string } = {},
): Promise<RunRow[]> {
  await connection(); // request-time data: never prerender
  const rows = await db()
    .select({
      id: pipelineRuns.id,
      pipelineName: pipelines.name,
      status: pipelineRuns.status,
      trigger: pipelineRuns.trigger,
      startedAt: pipelineRuns.startedAt,
      finishedAt: pipelineRuns.finishedAt,
      stats: pipelineRuns.stats,
      error: pipelineRuns.error,
    })
    .from(pipelineRuns)
    .innerJoin(pipelines, eq(pipelines.id, pipelineRuns.pipelineId))
    .where(filter.dataSourceId ? eq(pipelines.dataSourceId, filter.dataSourceId) : undefined)
    .orderBy(desc(pipelineRuns.startedAt))
    .limit(limit);
  return rows.map((row) => ({ ...row, stats: row.stats as Partial<RunStats> }));
}

export type OverviewStats = {
  lastRun: RunRow | null;
  routesListed: number | null;
  changesLast30Days: number;
  errorsLast30Days: number;
};

export async function getOverviewStats(): Promise<OverviewStats> {
  await connection(); // must precede `new Date()` so it is evaluated per request
  const now = new Date();
  const runs = await listRecentRuns(60);
  const since = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const recent = runs.filter((run) => run.startedAt >= since);
  const sum = (pick: (s: Partial<RunStats>) => number | undefined) =>
    recent.reduce((total, run) => total + (pick(run.stats) ?? 0), 0);
  return {
    lastRun: runs[0] ?? null,
    routesListed: runs[0]?.stats.routesListed ?? null,
    changesLast30Days: sum((s) => (s.new ?? 0) + (s.changed ?? 0)),
    errorsLast30Days: sum((s) => (s.fetchErrors ?? 0) + (s.contractErrors ?? 0)),
  };
}

