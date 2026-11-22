import "server-only";

import { requireUser } from "@/server/auth/session";

import { desc, eq, sql } from "drizzle-orm";

import { db } from "@/server/db/client";
import { dataQualityResults } from "@/server/db/schema";

import { type DqSummary, summarize } from "../domain";

export type LatestQuality = {
  checkedAt: Date;
  summary: DqSummary;
  results: (typeof dataQualityResults.$inferSelect)[];
} | null;

export async function getLatestQuality(): Promise<LatestQuality> {
  await requireUser();
  const [latest] = await db()
    .select({ invocationId: dataQualityResults.invocationId, checkedAt: dataQualityResults.checkedAt })
    .from(dataQualityResults)
    .orderBy(desc(dataQualityResults.checkedAt))
    .limit(1);
  if (!latest) return null;

  const results = await db()
    .select()
    .from(dataQualityResults)
    .where(eq(dataQualityResults.invocationId, latest.invocationId))
    .orderBy(dataQualityResults.passed, dataQualityResults.dataset, dataQualityResults.rule);
  return { checkedAt: latest.checkedAt, summary: summarize(results), results };
}

export type QualityTrendPoint = { checkedAt: Date; total: number; passed: number; failed: number };

export async function getQualityTrend(limit = 30): Promise<QualityTrendPoint[]> {
  await requireUser();
  const rows = await db()
    .select({
      checkedAt: sql<Date>`max(${dataQualityResults.checkedAt})`.mapWith((value) => new Date(value)),
      total: sql<number>`count(*) filter (where ${dataQualityResults.status} <> 'skipped')`.mapWith(Number),
      passed: sql<number>`count(*) filter (where ${dataQualityResults.passed})`.mapWith(Number),
      failed: sql<number>`count(*) filter (where not ${dataQualityResults.passed})`.mapWith(Number),
    })
    .from(dataQualityResults)
    .groupBy(dataQualityResults.invocationId)
    .orderBy(desc(sql`max(${dataQualityResults.checkedAt})`))
    .limit(limit);
  return rows.reverse();
}
