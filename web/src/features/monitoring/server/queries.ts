import "server-only";

import { requireUser } from "@/server/auth/session";


import { listRecentRuns, type RunRow } from "@/features/pipelines/server/queries";
import { getJobRuns } from "@/server/integrations/glue";
import { getQueueDepth, type QueueDepth } from "@/server/integrations/sqs";
import { platformResources } from "@/server/platform";

import { type GlueRunView, toGlueRunView } from "../domain";

export type MonitoringSnapshot = {
  queue: QueueDepth | null;
  dlq: QueueDepth | null;
  glueRuns: GlueRunView[] | null;
  runs: RunRow[];
  awsError: boolean;
};

/** AWS signals are fetched live; if AWS is unreachable the DB part still renders. */
export async function getMonitoringSnapshot(): Promise<MonitoringSnapshot> {
  await requireUser();
  const [queue, dlq, glue, runs] = await Promise.allSettled([
    getQueueDepth(platformResources.routesQueue),
    getQueueDepth(platformResources.routesDlq),
    getJobRuns(platformResources.glueJob, 10),
    listRecentRuns(30),
  ]);
  const value = <T,>(result: PromiseSettledResult<T>) => (result.status === "fulfilled" ? result.value : null);
  if (runs.status === "rejected") throw runs.reason;

  return {
    queue: value(queue),
    dlq: value(dlq),
    glueRuns: value(glue)?.map(toGlueRunView) ?? null,
    runs: runs.value,
    awsError: [queue, dlq, glue].some((result) => result.status === "rejected"),
  };
}
