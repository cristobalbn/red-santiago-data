/**
 * Shape of a sweep run as the app shows it. The run is closed (status and
 * statistics derived from the route results) by the finalizer Lambda in
 * ingestion/src/rsd_ingestion/runs.py, which publishes serving/runs.json.
 */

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
  published?: number;
  held?: number;
  /** Listed by red.cl but published empty; not an error. */
  noData?: number;
  routesAdded: string[];
  routesRemoved: string[];
  /** Routes that could not be stored in this run, with the reason. */
  failedRoutes: { code: string; status: string; detail: string | null }[];
};

/** Daily sweeps are expected: one missed cycle is tolerated before data counts as stale. */
const STALE_AFTER_MS = 2 * 24 * 60 * 60 * 1000;

export function isStale(date: Date, now = Date.now()): boolean {
  return now - date.getTime() > STALE_AFTER_MS;
}

/** The finalizer closes a run as "succeeded" even if some routes failed; that is a partial result. */
export function runOutcome({ status, stats }: { status: string; stats: Partial<RunStats> }): string {
  if (status !== "succeeded") return status;
  const errors = (stats.fetchErrors ?? 0) + (stats.contractErrors ?? 0);
  const missing = (stats.routesEnqueued ?? 0) - (stats.routesProcessed ?? stats.routesEnqueued ?? 0);
  return errors > 0 || missing > 0 ? "partial" : status;
}
