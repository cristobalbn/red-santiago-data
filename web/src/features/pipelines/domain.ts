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
  /** Listed by red.cl but published empty; not an error. */
  noData?: number;
  routesAdded: string[];
  routesRemoved: string[];
  /** Routes that could not be stored in this run, with the reason. */
  failedRoutes: { code: string; status: string; detail: string | null }[];
};
