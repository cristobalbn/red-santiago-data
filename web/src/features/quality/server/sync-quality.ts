import "server-only";

import { db } from "@/server/db/client";
import { dataQualityResults } from "@/server/db/schema";
import { getJson, listObjects, mapLimit } from "@/server/integrations/s3";

import { dqDocumentSchema, toRows } from "../domain";

const PREFIX = "ops/data_quality/";

/** Imports dbt test results from the data lake. Idempotent per (invocation, test). */
export async function syncQuality(): Promise<{ invocations: number; rows: number }> {
  const keys = (await listObjects(PREFIX)).map((o) => o.key).filter((key) => key.endsWith(".json"));
  const documents = (await mapLimit(keys, 8, getJson)).map((raw) => dqDocumentSchema.parse(raw));
  const rows = documents.flatMap(toRows);
  if (rows.length) {
    await db()
      .insert(dataQualityResults)
      .values(rows)
      .onConflictDoNothing({ target: [dataQualityResults.invocationId, dataQualityResults.testId] });
  }
  return { invocations: documents.length, rows: rows.length };
}
