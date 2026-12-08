import "server-only";

import { type DataSource, DATA_SOURCES } from "@/config/sources";
import { canSeeDiagnostics, redactRun } from "@/features/pipelines/server/diagnostics";
import { type RunRow, toRunRow } from "@/features/pipelines/server/queries";
import { VIEW_PERMISSIONS } from "@/server/auth/permissions";
import { requireView } from "@/server/auth/session";
import { readRunsSnapshot } from "@/server/serving";

export type SourceOverview = {
  source: DataSource;
  lastRun: RunRow | null;
  /** Null when the published history could not be read; empty is a valid result. */
  recentRuns: RunRow[] | null;
  /** Whether error detail was included (monitoring:view). */
  canDiagnose: boolean;
};

/** Null if the history is missing, unreadable or malformed. */
async function readHistory(): Promise<RunRow[] | null> {
  try {
    const snapshot = await readRunsSnapshot();
    if (!snapshot) throw new Error("serving/runs.json does not exist");
    return snapshot.runs.map((run) => {
      const row = toRunRow(run);
      if (!row.stats || Number.isNaN(row.startedAt.getTime())) throw new Error(`Malformed run ${row.id}`);
      return row;
    });
  } catch (error) {
    console.error("Could not read sources run history", error);
    return null;
  }
}

/** A run belongs to a source only if its pipeline is declared for it. */
export async function listSourcesOverview(): Promise<SourceOverview[]> {
  const user = await requireView(VIEW_PERMISSIONS.sources);
  const canDiagnose = canSeeDiagnostics(user);
  // All published runs: other pipelines must not push a source's own out of the window.
  const runs = await readHistory();
  return DATA_SOURCES.map((source) => {
    const sourceRuns = runs?.filter((run) => source.pipelines.includes(run.pipeline));
    const recentRuns = sourceRuns?.slice(0, 10).map((run) => redactRun(run, canDiagnose)) ?? null;
    const lastRun = sourceRuns?.find((run) => run.scope !== "partial");
    return { source, lastRun: lastRun ? redactRun(lastRun, canDiagnose) : null, recentRuns, canDiagnose };
  });
}
