import "server-only";

import { listRecentRuns, type RunRow } from "@/features/pipelines/server/queries";
import { VIEW_PERMISSIONS } from "@/server/auth/permissions";
import { requireView } from "@/server/auth/session";
import { listProjectAlarms, type AlarmView } from "@/server/integrations/cloudwatch";
import { getJobRuns } from "@/server/integrations/glue";
import { getQueueDepth, type QueueDepth } from "@/server/integrations/sqs";
import { platformResources } from "@/server/platform";

import { type GlueRunView, toGlueRunView } from "../domain";

/** A null value marks a failed read. Zero counts and empty histories are valid results. */
export type MonitoringSnapshot = {
  queue: QueueDepth | null;
  dlq: QueueDepth | null;
  glueRuns: GlueRunView[] | null;
  runs: RunRow[] | null;
  alarms: AlarmView[] | null;
};

/** These reads are independent so a failure never hides the other results. */
export async function getMonitoringSnapshot(): Promise<MonitoringSnapshot> {
  await requireView(VIEW_PERMISSIONS.monitoring);
  const [queue, dlq, glue, runs, alarms] = await Promise.allSettled([
    getQueueDepth(platformResources.routesQueue),
    getQueueDepth(platformResources.routesDlq),
    getJobRuns(platformResources.glueJob, 10),
    listRecentRuns(30, VIEW_PERMISSIONS.monitoring),
    listProjectAlarms(),
  ]);
  const value = <T,>(result: PromiseSettledResult<T>) => (result.status === "fulfilled" ? result.value : null);
  if (runs.status === "rejected") console.error("Could not read monitoring ingestion history", runs.reason);

  return {
    queue: value(queue),
    dlq: value(dlq),
    glueRuns: value(glue)?.map(toGlueRunView) ?? null,
    runs: value(runs),
    alarms: value(alarms),
  };
}
