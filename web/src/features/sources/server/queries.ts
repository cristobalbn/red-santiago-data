import "server-only";

import { requireUser } from "@/server/auth/session";

import { asc } from "drizzle-orm";

import { listRecentRuns, type RunRow } from "@/features/pipelines/server/queries";
import { db } from "@/server/db/client";
import { dataSources } from "@/server/db/schema";

export type SourceOverview = {
  source: typeof dataSources.$inferSelect;
  lastRun: RunRow | null;
  recentRuns: RunRow[];
};

export async function listSourcesOverview(): Promise<SourceOverview[]> {
  await requireUser();
  const sources = await db().select().from(dataSources).orderBy(asc(dataSources.name));
  return Promise.all(
    sources.map(async (source) => {
      const recentRuns = await listRecentRuns(10, { dataSourceId: source.id });
      return { source, lastRun: recentRuns[0] ?? null, recentRuns };
    }),
  );
}
