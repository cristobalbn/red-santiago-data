import "server-only";

import { z } from "zod";

import { getCachedJson, getJson, listObjects, mapLimit } from "@/server/integrations/s3";

/**
 * Serving layer (decision 017): files the daily pipeline publishes to the data
 * lake for the web. The app reads them directly (cached); nothing is copied into
 * PostgreSQL and there is no manual sync.
 *
 *   serving/runs.json              closed sweep runs (finalizer Lambda)
 *   serving/network/*.json         current network (publisher Lambda)
 *   ops/data_quality/**.json       dbt test results (dbt Lambda)
 */

// ------------------------------------------------------------------ runs

export type ServingRun = {
  id: string;
  pipeline: string;
  status: "running" | "succeeded" | "failed" | "aborted";
  trigger: "schedule" | "manual";
  scope?: "full" | "partial";
  startedAt: string;
  finishedAt: string | null;
  stats: Record<string, unknown>;
  error: string | null;
};

/** Decision 035: origin of the last Silver/Gold rebuild. Optional; absent in older data. */
export const lastBuildSchema = z.object({
  id: z.string().min(1),
  source: z.enum(["sweep", "execution"]),
  builtAt: z.string().optional(),
});
export type LastBuild = z.infer<typeof lastBuildSchema>;

export function readRunsSnapshot() {
  return getCachedJson<{ generatedAt: string; runs: ServingRun[]; lastBuild?: unknown }>("serving/runs.json", 60_000);
}

export async function readRuns(): Promise<ServingRun[]> {
  return (await readRunsSnapshot())?.runs ?? [];
}

// ------------------------------------------------------------------ network

export type ServingDestination = { direction: string; destination: string | null; meters: number };

export type ServingRoute = {
  code: string;
  operator: string | null;
  color: string | null;
  stops: number;
  meters: number;
  destinations: ServingDestination[];
  comunas: string[];
  validFrom: string | null;
  firstSeen: string | null;
  versionCount: number;
  /** False when red.cl no longer lists the route (retired). */
  listed?: boolean;
};

export type ServingStop = {
  code: string;
  name: string | null;
  comuna: string | null;
  axis: string | null;
  lon: number;
  lat: number;
  routes: string[];
};

export type ServingSchedule = {
  routeCode: string;
  direction: string;
  dayType: string;
  dayTypeRaw: string | null;
  start: string | null;
  end: string | null;
};

export type ServingRouteStop = {
  sequence: number;
  code: string | null;
  name: string | null;
  comuna: string | null;
  axis: string | null;
  lon: number | null;
  lat: number | null;
};

export type ServingRouteDetail = ServingRoute & {
  directions: (ServingDestination & {
    isItinerary: boolean;
    stopCount: number;
    path: [number, number][];
    stops: ServingRouteStop[];
  })[];
  schedules: Omit<ServingSchedule, "routeCode">[];
  changes: { date: string; type: string; stops: boolean; shape: boolean; schedule: boolean; operator: boolean }[];
};

export type NetworkMeta = {
  builtAt: string;
  routes: number;
  stops: number;
  meters: number;
  retired?: string[];
  /** Decision 035: sweep (or execution) id the published network was built from. */
  builtFromRun?: string;
};

const NETWORK = "serving/network";

export const readNetworkMeta = () => getCachedJson<NetworkMeta>(`${NETWORK}/meta.json`);

export const readNetworkRoutesDocument = () => getCachedJson<{ builtAt: string; routes: ServingRoute[] }>(`${NETWORK}/routes.json`);
export const readNetworkStopsDocument = () => getCachedJson<{ builtAt: string; stops: ServingStop[] }>(`${NETWORK}/stops.json`);
export const readNetworkSchedulesDocument = () => getCachedJson<{ builtAt: string; schedules: ServingSchedule[] }>(`${NETWORK}/schedules.json`);

export const readNetworkChangesDocument = () => getCachedJson<{
  builtAt: string;
  changes: { routeCode: string; date: string; type: string; stops?: boolean; shape?: boolean; schedule?: boolean; operator?: boolean }[];
}>(`${NETWORK}/changes.json`);

export async function readNetworkRoutes(): Promise<ServingRoute[]> {
  return (await readNetworkRoutesDocument())?.routes ?? [];
}

export async function readNetworkStops(): Promise<ServingStop[]> {
  return (await readNetworkStopsDocument())?.stops ?? [];
}

export async function readNetworkSchedules(): Promise<ServingSchedule[]> {
  return (await readNetworkSchedulesDocument())?.schedules ?? [];
}

export type ServingLine = { code: string; direction: string; color: string | null; path: [number, number][] };

/** Every shape, simplified (~20 m), for the network map's "Trazados" view. */
export async function readNetworkLines(): Promise<ServingLine[]> {
  return (await getCachedJson<{ lines: ServingLine[] }>(`${NETWORK}/lines.json`))?.lines ?? [];
}

/** Route codes are short alphanumerics (101, B08, 210v); anything else is rejected. */
export function isRouteCode(code: string): boolean {
  return /^[A-Za-z0-9]{1,8}$/.test(code);
}

export async function readRouteDetail(code: string): Promise<ServingRouteDetail | null> {
  if (!isRouteCode(code)) return null;
  return getCachedJson<ServingRouteDetail>(`${NETWORK}/route/${code}.json`);
}

// ------------------------------------------------------------------ data quality

/** Every dbt evaluation document (raw), newest last. Cached as a whole. */
let qualityCache: { at: number; documents: unknown[] } | null = null;

export async function readQualityDocuments(): Promise<unknown[]> {
  if (qualityCache && Date.now() - qualityCache.at < 5 * 60_000) return qualityCache.documents;
  const keys = (await listObjects("ops/data_quality/")).map((o) => o.key).filter((key) => key.endsWith(".json"));
  const documents = await mapLimit(keys, 8, getJson);
  qualityCache = { at: Date.now(), documents };
  return documents;
}
