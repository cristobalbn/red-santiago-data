/** Glue on-demand prices in us-east-2 (official price list, 2026-11-21), USD per DPU-hour. */
export const GLUE_DPU_HOUR_USD = { STANDARD: 0.44, FLEX: 0.29 } as const;

/** Estimated cost of a Glue job run from its billed DPU-seconds. */
export function glueRunCostUsd(dpuSeconds: number, executionClass: string | undefined): number {
  const rate = executionClass === "FLEX" ? GLUE_DPU_HOUR_USD.FLEX : GLUE_DPU_HOUR_USD.STANDARD;
  return (Math.max(dpuSeconds, 0) / 3600) * rate;
}

export type GlueRunView = {
  id: string;
  state: string;
  startedAt: Date | null;
  executionSeconds: number;
  dpuSeconds: number;
  costUsd: number;
  error: string | null;
};

/** Subset of the Glue `JobRun` shape this module relies on. */
export type GlueJobRunLike = {
  Id?: string;
  JobRunState?: string;
  StartedOn?: Date;
  ExecutionTime?: number;
  DPUSeconds?: number;
  ExecutionClass?: string;
  ErrorMessage?: string;
};

export function toGlueRunView(run: GlueJobRunLike): GlueRunView {
  const dpuSeconds = run.DPUSeconds ?? 0;
  return {
    id: run.Id ?? "",
    state: run.JobRunState ?? "UNKNOWN",
    startedAt: run.StartedOn ?? null,
    executionSeconds: run.ExecutionTime ?? 0,
    dpuSeconds,
    costUsd: glueRunCostUsd(dpuSeconds, run.ExecutionClass),
    error: run.ErrorMessage ?? null,
  };
}
