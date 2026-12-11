import "server-only";

import { cache } from "react";

import { dqDocumentSchema, summarize, toRows } from "@/features/quality/domain";
import { VIEW_PERMISSIONS } from "@/server/auth/permissions";
import { requireView } from "@/server/auth/session";
import { getJobRuns } from "@/server/integrations/glue";
import { platformResources } from "@/server/platform";
import { lastBuildSchema, readNetworkMeta, readQualityDocuments, readRunsSnapshot } from "@/server/serving";

import { buildPhases, evidenceOf, type GoldEvaluation, type Origin, type Phase, resolveOrigin, runWindow, type SilverAttempt } from "../phases";
import { canSeeDiagnostics, redactRun } from "./diagnostics";
import { type RunRow, toRunRow } from "./queries";

export type RunDiagnosis = {
  run: RunRow;
  /** Null when the evidence could not be read. */
  silver: SilverAttempt[] | null;
  gold: GoldEvaluation[] | null;
};

export type PipelineOperations = {
  canDiagnose: boolean;
  /** Null when the published history could not be read; empty is a valid result. */
  runs: RunRow[] | null;
  phases: Phase[];
  /** What originated the last Silver/Gold rebuild (decision 035); "none" for data without an id. */
  buildOrigin: Origin;
  diagnoses: RunDiagnosis[];
};

const SWEEP_PIPELINE = "redcl_daily_sweep";

async function readHistory(): Promise<RunRow[]> {
  const snapshot = await readRunsSnapshot();
  if (!snapshot) throw new Error("serving/runs.json does not exist");
  return snapshot.runs.map((raw) => {
    const run = toRunRow(raw);
    if (!run.stats || Number.isNaN(run.startedAt.getTime())) throw new Error(`Malformed run ${run.id}`);
    return run;
  });
}

async function readSilverAttempts(canDiagnose: boolean): Promise<SilverAttempt[]> {
  return (await getJobRuns(platformResources.glueJob, 20)).map((job) => ({
    id: job.Id ?? "",
    state: job.JobRunState ?? "UNKNOWN",
    startedAt: job.StartedOn ?? null,
    error: canDiagnose ? (job.ErrorMessage ?? null) : null,
    builtFromRun: job.Arguments?.["--built_from_run"] ?? null,
  }));
}

async function readGoldEvaluations(canDiagnose: boolean): Promise<GoldEvaluation[]> {
  return (await readQualityDocuments()).flatMap((raw) => {
    const parsed = dqDocumentSchema.safeParse(raw);
    if (!parsed.success || parsed.data.results.length === 0) return [];
    const rows = toRows(parsed.data);
    const { total, failed, warnings } = summarize(rows);
    return [{
      invocationId: parsed.data.invocation_id,
      builtFromRun: parsed.data.built_from_run ?? null,
      checkedAt: rows[0].checkedAt,
      total,
      failed,
      warnings,
      skipped: rows.filter((row) => row.status === "skipped").length,
      errors: canDiagnose
        ? rows
          .filter((row) => row.status === "fail" || row.status === "error")
          .map((row) => `${row.testName}: ${row.message ?? "sin mensaje"}`)
        : [],
    }];
  });
}

/** Marker of the last completed network publication; null when there is none. */
async function readPublished(): Promise<{ builtAt: Date; builtFromRun: string | null } | null> {
  const meta = await readNetworkMeta();
  if (!meta) return null;
  const builtAt = new Date(meta.builtAt);
  if (Number.isNaN(builtAt.getTime())) throw new Error("Malformed network meta");
  return { builtAt, builtFromRun: meta.builtFromRun || null };
}

async function readLastBuild() {
  const parsed = lastBuildSchema.safeParse((await readRunsSnapshot())?.lastBuild);
  return parsed.success ? parsed.data : null;
}

/** Each read is independent: a failure marks its phase unknown and keeps the rest. */
export const getPipelineOperations = cache(async (): Promise<PipelineOperations> => {
  const user = await requireView(VIEW_PERMISSIONS.pipelines);
  const canDiagnose = canSeeDiagnostics(user);
  const [history, silver, gold, published, lastBuildRead] = await Promise.allSettled([
    readHistory(),
    readSilverAttempts(canDiagnose),
    readGoldEvaluations(canDiagnose),
    readPublished(),
    readLastBuild(),
  ]);
  for (const read of [history, silver, gold, published, lastBuildRead]) {
    if (read.status === "rejected") console.error("Could not read pipeline evidence", read.reason);
  }
  const attempts = silver.status === "fulfilled" ? silver.value : null;
  const evaluations = gold.status === "fulfilled" ? gold.value : null;
  const runs = history.status === "fulfilled" ? history.value : null;
  const sweeps = runs?.filter((run) => run.pipeline === SWEEP_PIPELINE);
  const fullSweep = sweeps?.find((run) => run.scope !== "partial");
  const lastBuild = lastBuildRead.status === "fulfilled" ? lastBuildRead.value : null;
  const publication = published.status === "fulfilled" ? published.value : undefined;
  const origins = { sweepIds: sweeps?.map((run) => run.id) ?? [], lastBuild };
  const publishedFrom = resolveOrigin(publication?.builtFromRun, origins);
  // The build marker wins; otherwise the latest evidence that carries an id.
  const latestEvaluationId = [...(evaluations ?? [])].sort((a, b) => b.checkedAt.getTime() - a.checkedAt.getTime())
    .find((evaluation) => evaluation.builtFromRun)?.builtFromRun;
  const buildOrigin = resolveOrigin(lastBuild?.id ?? latestEvaluationId ?? publication?.builtFromRun, origins);

  return {
    canDiagnose,
    runs: runs?.slice(0, 30).map((run) => redactRun(run, canDiagnose)) ?? null,
    phases: buildPhases({
      run: sweeps ? (fullSweep ?? null) : undefined,
      attempts,
      evaluations,
      builtAt: publication === undefined ? undefined : (publication?.builtAt ?? null),
      publishedFrom,
      now: Date.now(),
    }),
    buildOrigin,
    diagnoses: (sweeps ?? []).slice(0, 10).map((run, index, newest) => {
      const window = runWindow(run, newest[index - 1]?.startedAt);
      return {
        run: redactRun(run, canDiagnose),
        silver: attempts && evidenceOf(attempts, (attempt) => attempt.startedAt, run, window),
        gold: evaluations && evidenceOf(evaluations, (evaluation) => evaluation.checkedAt, run, window),
      };
    }),
  };
});
