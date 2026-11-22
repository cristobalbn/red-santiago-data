import "server-only";

import { type DataSource, DATA_SOURCES } from "@/config/sources";
import { listRecentRuns, type RunRow } from "@/features/pipelines/server/queries";

export type SourceOverview = {
  source: DataSource;
  lastRun: RunRow | null;
  recentRuns: RunRow[];
};

/** Every run today belongs to the red.cl sweep, the only source. */
export async function listSourcesOverview(): Promise<SourceOverview[]> {
  const recentRuns = await listRecentRuns(10);
  return DATA_SOURCES.map((source) => ({ source, lastRun: recentRuns[0] ?? null, recentRuns }));
}
