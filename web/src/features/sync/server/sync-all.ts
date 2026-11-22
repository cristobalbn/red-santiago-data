import "server-only";

import { syncRuns } from "@/features/pipelines/server/sync-runs";
import { syncQuality } from "@/features/quality/server/sync-quality";

export type SyncAllSummary = {
  runs: Awaited<ReturnType<typeof syncRuns>>;
  quality: Awaited<ReturnType<typeof syncQuality>>;
};

/** Imports everything the app mirrors from the data lake (pipeline runs, data quality). */
export async function syncAll(): Promise<SyncAllSummary> {
  const runs = await syncRuns();
  const quality = await syncQuality();
  return { runs, quality };
}
