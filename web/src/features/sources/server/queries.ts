import "server-only";

import { type DataSource, DATA_SOURCES } from "@/config/sources";
import { listRecentRuns, type RunRow } from "@/features/pipelines/server/queries";

export type SourceOverview = {
  source: DataSource;
  lastRun: RunRow | null;
  recentRuns: RunRow[];
};

/** A run belongs to a source only if its pipeline is declared for it. */
export async function listSourcesOverview(): Promise<SourceOverview[]> {
  // All published runs: other pipelines must not push a source's own out of the window.
  const runs = await listRecentRuns(Infinity);
  return DATA_SOURCES.map((source) => {
    const recentRuns = runs.filter((run) => source.pipelines.includes(run.pipeline)).slice(0, 10);
    return { source, lastRun: recentRuns[0] ?? null, recentRuns };
  });
}
