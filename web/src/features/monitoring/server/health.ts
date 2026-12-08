import "server-only";

import { isStale } from "@/features/pipelines/domain";
import { dqDocumentSchema } from "@/features/quality/domain";
import { VIEW_PERMISSIONS } from "@/server/auth/permissions";
import { requireView } from "@/server/auth/session";
import { readNetworkMeta, readQualityDocuments, readRunsSnapshot } from "@/server/serving";

/** "unreadable": the read failed. "missing": it worked and there is nothing published. */
export type Freshness =
  | { state: "unreadable" | "missing" }
  | { state: "current" | "stale" | "dated"; at: Date };

export type PlatformHealth = {
  /** Whether the data lake answered all, some or none of the reads below. */
  lake: "ok" | "partial" | "down";
  sweeps: Freshness;
  network: Freshness;
  quality: Freshness;
};

function aged(at: Date | null): Freshness {
  if (!at) return { state: "missing" };
  return { state: isStale(at) ? "stale" : "current", at };
}

function latest(values: (string | null | undefined)[]): Date | null {
  const times = values.map((value) => (value ? new Date(value).getTime() : NaN)).filter(Number.isFinite);
  return times.length ? new Date(Math.max(...times)) : null;
}

async function sweepFreshness(): Promise<Freshness> {
  const snapshot = await readRunsSnapshot();
  return aged(latest((snapshot?.runs ?? []).filter((run) => run.scope !== "partial").map((run) => run.finishedAt)));
}

async function networkFreshness(): Promise<Freshness> {
  return aged(latest([(await readNetworkMeta())?.builtAt]));
}

/** dbt only runs when routes change, so the age of the last evaluation says nothing by itself. */
async function qualityFreshness(): Promise<Freshness> {
  const at = latest((await readQualityDocuments()).map((raw) => {
    const parsed = dqDocumentSchema.safeParse(raw);
    if (!parsed.success) return null;
    const { generated_at: generatedAt } = parsed.data;
    return generatedAt.endsWith("Z") ? generatedAt : `${generatedAt}Z`;
  }));
  return at ? { state: "dated", at } : { state: "missing" };
}

export async function getPlatformHealth(): Promise<PlatformHealth> {
  await requireView(VIEW_PERMISSIONS.monitoring);
  const reads = await Promise.allSettled([sweepFreshness(), networkFreshness(), qualityFreshness()]);
  const [sweeps, network, quality] = reads.map((read): Freshness => {
    if (read.status === "fulfilled") return read.value;
    console.error("Could not read data freshness", read.reason);
    return { state: "unreadable" };
  });
  const failed = reads.filter((read) => read.status === "rejected").length;
  return { lake: failed === 0 ? "ok" : failed === reads.length ? "down" : "partial", sweeps, network, quality };
}
