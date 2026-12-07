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
async function evaluations(): Promise<{ all: DqResultRow[][]; unreadable: number }> {
  const documents = await readQualityDocuments();
  const parsed = documents.flatMap((raw) => {
    const result = dqDocumentSchema.safeParse(raw);
    return result.success ? [toRows(result.data)] : [];
  });
  const all = parsed
    .filter((rows) => rows.length > 0)
    .sort((a, b) => a[0].checkedAt.getTime() - b[0].checkedAt.getTime());
  return { all, unreadable: documents.length - parsed.length };
}

function toLatest(all: DqResultRow[][]): LatestQuality {
  const latest = all.at(-1);
  if (!latest) return null;
  // Failures first, then by dataset and rule.
  const results = latest.toSorted(
    (a, b) => Number(a.passed) - Number(b.passed) || a.dataset.localeCompare(b.dataset) || a.rule.localeCompare(b.rule),
  );
  return { checkedAt: latest[0].checkedAt, summary: summarize(results), results };
}

export async function getLatestQuality(): Promise<LatestQuality> {
  await requireView(VIEW_PERMISSIONS.quality);
  return toLatest((await evaluations()).all);
}

export type QualityTrendPoint = { checkedAt: Date; total: number; passed: number; failed: number };

export type QualityReport = {
  latest: LatestQuality;
  trend: QualityTrendPoint[];
  /** Published documents that do not match the expected format and were left out. */
  unreadable: number;
};

/** Null when the results could not be read, which is not the same as having none. */
export async function getQualityReport(limit = 30): Promise<QualityReport | null> {
  await requireView(VIEW_PERMISSIONS.quality);
  let read;
  try {
    read = await evaluations();
  } catch (error) {
    console.error("Could not read quality results", error);
    return null;
  }
  const trend = read.all.slice(-limit).map((rows) => {
    const { total, passed, warnings, failed } = summarize(rows);
    return { checkedAt: rows[0].checkedAt, total, passed: passed + warnings, failed };
  });
  return { latest: toLatest(read.all), trend, unreadable: read.unreadable };
}
