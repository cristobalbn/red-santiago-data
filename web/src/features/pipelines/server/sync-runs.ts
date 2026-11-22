import "server-only";

import { eq, inArray } from "drizzle-orm";

import { db } from "@/server/db/client";
import { dataSources, pipelineRuns, pipelines } from "@/server/db/schema";
import { getJson, listObjects, mapLimit } from "@/server/integrations/s3";

import { deriveRun, isTerminal, routeResultSchema, runRecordSchema } from "../domain";

const RUNS_PREFIX = "ops/pipeline_runs/";
const RESULTS_PREFIX = "ops/route_results";
const PIPELINE_KEY = "redcl_daily_sweep";

/** Creates the red.cl source and its pipeline if they don't exist yet. */
async function ensurePipeline(): Promise<string> {
  const [source] = await db()
    .insert(dataSources)
    .values({
      key: "redcl",
      name: "Red Movilidad (red.cl)",
      kind: "rest_api",
      baseUrl: "https://www.red.cl/restservice_v2/rest",
      config: { rateLimitSeconds: 3, endpoints: ["getservicios/all", "conocerecorrido"] },
    })
    .onConflictDoUpdate({ target: dataSources.key, set: { name: "Red Movilidad (red.cl)" } })
    .returning({ id: dataSources.id });

  const [pipeline] = await db()
    .insert(pipelines)
    .values({
      key: PIPELINE_KEY,
      name: "Barrido diario de recorridos",
      description: "Descarga los recorridos de red.cl y guarda en Bronze solo los que cambiaron.",
      dataSourceId: source.id,
      schedule: "cron(0 4 * * ? *) America/Santiago",
    })
    .onConflictDoUpdate({ target: pipelines.key, set: { dataSourceId: source.id } })
    .returning({ id: pipelines.id });
  return pipeline.id;
}

export type SyncSummary = { imported: number; updated: number; skipped: number };

/**
 * Imports pipeline runs from the data lake into PostgreSQL. Idempotent: the run
 * id is the primary key, and runs already in a terminal state are skipped.
 */
export async function syncRuns(): Promise<SyncSummary> {
  const pipelineId = await ensurePipeline();
  const recordKeys = (await listObjects(RUNS_PREFIX)).map((o) => o.key).filter((key) => key.endsWith(".json"));
  const records = (await mapLimit(recordKeys, 8, getJson)).map((raw) => runRecordSchema.parse(raw));

  const known = records.length
    ? await db()
        .select({ id: pipelineRuns.id, status: pipelineRuns.status })
        .from(pipelineRuns)
        .where(inArray(pipelineRuns.id, records.map((r) => r.run_id)))
    : [];
  const knownStatus = new Map(known.map((row) => [row.id, row.status]));
  const summary: SyncSummary = { imported: 0, updated: 0, skipped: 0 };

  for (const record of records) {
    const previous = knownStatus.get(record.run_id);
    if (previous && isTerminal(previous)) {
      summary.skipped++;
      continue;
    }
    const day = record.fetched_date ?? record.started_at.slice(0, 10);
    const prefix = `${RESULTS_PREFIX}/run_date=${day}/run_id=${record.run_id}/`;
    const objects = await listObjects(prefix);
    const aborted = objects.some((o) => o.key.endsWith("/_ABORTED"));
    const resultKeys = objects.map((o) => o.key).filter((key) => key.endsWith(".json"));
    // The run ends when its last route result was written, not when we sync it.
    const lastWrite = objects.reduce<Date | null>(
      (latest, o) => (o.lastModified && (!latest || o.lastModified > latest) ? o.lastModified : latest),
      null,
    );
    const results = (await mapLimit(resultKeys, 16, getJson)).map((raw) => routeResultSchema.parse(raw));
    const run = deriveRun(record, results, aborted);

    const values = {
      status: run.status,
      stats: run.stats,
      error: run.error,
      finishedAt: run.status === "running" ? null : (lastWrite ?? new Date()),
    };
    if (previous) {
      await db().update(pipelineRuns).set(values).where(eq(pipelineRuns.id, record.run_id));
      summary.updated++;
    } else {
      await db()
        .insert(pipelineRuns)
        .values({
          id: record.run_id,
          pipelineId,
          trigger: record.routes_enqueued !== undefined && record.routes_enqueued < record.routes_listed
            ? "manual"
            : "schedule",
          startedAt: new Date(record.started_at),
          ...values,
        });
      summary.imported++;
    }
  }
  return summary;
}
