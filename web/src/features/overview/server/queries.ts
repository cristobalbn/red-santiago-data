import "server-only";

import { cache } from "react";

import { isStale } from "@/features/pipelines/domain";
import { toRunRow, type RunRow } from "@/features/pipelines/server/queries";
import { VIEW_PERMISSIONS } from "@/server/auth/permissions";
import { requireView } from "@/server/auth/session";
import { readRunsSnapshot } from "@/server/serving";

const dayMs = 24 * 60 * 60 * 1000;

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function sumPair(first: number | undefined, second: number | undefined): number | null {
  return isCount(first) && isCount(second) ? first + second : null;
}

export function runActivity(stats: RunRow["stats"]) {
  return {
    changes: sumPair(stats.new, stats.changed),
    errors: sumPair(stats.fetchErrors, stats.contractErrors),
  };
}

function sumWindow(counts: (number | null)[]): number | null {
  if (!counts.length) return null;
  let total = 0;
  for (const count of counts) {
    if (count === null) return null;
    total += count;
  }
  return total;
}

export const getOverviewStats = cache(async () => {
  await requireView(VIEW_PERMISSIONS.overview);
  const snapshot = await readRunsSnapshot().catch((error: unknown) => {
    console.error("Could not read overview sweep history", error);
    return null;
  });
  if (!snapshot || !Array.isArray(snapshot.runs)) return null;

  const now = Date.now();
  const runs = snapshot.runs.map(toRunRow).filter(({ startedAt }) => startedAt.getTime() <= now);
  const recent = runs.filter(({ startedAt }) => startedAt.getTime() >= now - 30 * dayMs);
  const activity = recent.map(({ stats }) => runActivity(stats));
  const publishedAt = new Date(snapshot.generatedAt);
  const fullRuns = runs.filter(({ scope }) => scope !== "partial");
  const lastCompletedAt = fullRuns.reduce<Date | null>((latest, { finishedAt }) =>
    finishedAt && finishedAt.getTime() <= now && (!latest || finishedAt > latest) ? finishedAt : latest,
  null);
  const lastFullRun = fullRuns[0];
  const routesListed = lastFullRun?.stats.routesListed;

  return {
    recentRuns: runs.slice(0, 12),
    lastFullRun,
    publishedAt: Number.isFinite(publishedAt.getTime()) ? publishedAt : null,
    lastCompletedAt,
    isStale: lastCompletedAt !== null && isStale(lastCompletedAt, now),
    hasRecentRuns: recent.length > 0,
    routesListed: isCount(routesListed) ? routesListed : null,
    changesLast30Days: sumWindow(activity.map(({ changes }) => changes)),
    errorsLast30Days: sumWindow(activity.map(({ errors }) => errors)),
  };
});
