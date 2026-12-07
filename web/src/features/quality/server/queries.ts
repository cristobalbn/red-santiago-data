import "server-only";

import { VIEW_PERMISSIONS } from "@/server/auth/permissions";
import { requireView } from "@/server/auth/session";
import { readQualityDocuments } from "@/server/serving";

import { dqDocumentSchema, type DqResultRow, type DqSummary, summarize, toRows } from "../domain";

export type LatestQuality = {
  checkedAt: Date;
  summary: DqSummary;
  results: DqResultRow[];
} | null;

/** Each dbt build publishes one document; parse and order them oldest to newest. */
async function evaluations(): Promise<DqResultRow[][]> {
  await requireView(VIEW_PERMISSIONS.quality);
  const documents = (await readQualityDocuments()).flatMap((raw) => {
    const parsed = dqDocumentSchema.safeParse(raw);
    return parsed.success ? [toRows(parsed.data)] : [];
  });
  return documents
    .filter((rows) => rows.length > 0)
    .sort((a, b) => a[0].checkedAt.getTime() - b[0].checkedAt.getTime());
}

export async function getLatestQuality(): Promise<LatestQuality> {
  const all = await evaluations();
  const latest = all.at(-1);
  if (!latest) return null;
  // Failures first, then by dataset and rule.
  const results = latest.toSorted(
    (a, b) => Number(a.passed) - Number(b.passed) || a.dataset.localeCompare(b.dataset) || a.rule.localeCompare(b.rule),
  );
  return { checkedAt: latest[0].checkedAt, summary: summarize(results), results };
}

export type QualityTrendPoint = { checkedAt: Date; total: number; passed: number; failed: number };

export async function getQualityTrend(limit = 30): Promise<QualityTrendPoint[]> {
  return (await evaluations()).slice(-limit).map((rows) => ({
    checkedAt: rows[0].checkedAt,
    total: rows.filter((row) => row.status !== "skipped").length,
    passed: rows.filter((row) => row.passed).length,
    failed: rows.filter((row) => !row.passed).length,
  }));
}
