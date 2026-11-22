/**
 * Pure logic to turn the records the ingestion writes to S3 into a pipeline
 * run as the app shows it. No I/O here, so it is unit-tested in isolation.
 */
import { z } from "zod";

/** s3://<lake>/ops/pipeline_runs/run_date=YYYY-MM-DD/<run_id>.json (written by the planner). */
export const runRecordSchema = z.object({
  run_id: z.uuid(),
  pipeline: z.string(),
  status: z.string(),
  started_at: z.string(),
  fetched_date: z.string().optional(),
  routes_listed: z.number().int().nonnegative(),
  routes_enqueued: z.number().int().nonnegative().optional(),
  routes_added: z.array(z.string()).default([]),
  routes_removed: z.array(z.string()).default([]),
});
export type RunRecord = z.infer<typeof runRecordSchema>;

/** s3://<lake>/ops/route_results/run_date=.../run_id=.../<code>.json (written by the fetcher). */
export const routeResultSchema = z.object({
  code: z.string(),
  status: z.enum(["new", "changed", "unchanged", "contract_error", "fetch_error"]),
  detail: z.string().nullable().optional(),
});
export type RouteResult = z.infer<typeof routeResultSchema>;

export type RunStatus = "running" | "succeeded" | "failed" | "aborted";

export type RunStats = {
  routesListed: number;
  routesEnqueued: number;
  routesProcessed: number;
  new: number;
  changed: number;
  unchanged: number;
  contractErrors: number;
  fetchErrors: number;
  routesAdded: string[];
  routesRemoved: string[];
  /** Routes that could not be stored in this run, with the reason. */
  failedRoutes: { code: string; status: string; detail: string | null }[];
};

export type DerivedRun = { status: RunStatus; stats: RunStats; error: string | null };

/** A run stuck without results for this long is considered failed. */
export const STALE_AFTER_MS = 2 * 60 * 60 * 1000;

export function deriveRun(
  record: RunRecord,
  results: RouteResult[],
  aborted: boolean,
  now: Date = new Date(),
): DerivedRun {
  const count = (status: RouteResult["status"]) => results.filter((r) => r.status === status).length;
  const enqueued = record.routes_enqueued ?? record.routes_listed;
  const stats: RunStats = {
    routesListed: record.routes_listed,
    routesEnqueued: enqueued,
    routesProcessed: results.length,
    new: count("new"),
    changed: count("changed"),
    unchanged: count("unchanged"),
    contractErrors: count("contract_error"),
    fetchErrors: count("fetch_error"),
    routesAdded: record.routes_added,
    routesRemoved: record.routes_removed,
    failedRoutes: results
      .filter((r) => r.status === "contract_error" || r.status === "fetch_error")
      .map((r) => ({ code: r.code, status: r.status, detail: r.detail ?? null }))
      .sort((a, b) => a.code.localeCompare(b.code)),
  };

  if (aborted) {
    return { status: "aborted", stats, error: "Barrido detenido por fallos consecutivos de la API" };
  }
  if (results.length >= enqueued) {
    const errors = stats.contractErrors + stats.fetchErrors;
    return {
      status: errors > 0 && errors === results.length ? "failed" : "succeeded",
      stats,
      error: errors > 0 ? `${errors} recorrido(s) con error` : null,
    };
  }
  const startedAt = new Date(record.started_at).getTime();
  if (now.getTime() - startedAt > STALE_AFTER_MS) {
    return {
      status: "failed",
      stats,
      error: `Incompleto: ${results.length} de ${enqueued} recorridos procesados`,
    };
  }
  return { status: "running", stats, error: null };
}

export function isTerminal(status: string): boolean {
  return status === "succeeded" || status === "failed" || status === "aborted";
}
