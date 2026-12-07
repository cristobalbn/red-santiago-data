import "server-only";

import { getLatestQuality } from "@/features/quality/server/queries";
import type { DqResultRow } from "@/features/quality/domain";
import { hasPermission, VIEW_PERMISSIONS } from "@/server/auth/permissions";
import { requireView } from "@/server/auth/session";


import { getTable, getTables } from "@/server/integrations/glue";

import { type Dataset, type Layer, LAYERS, toDataset } from "../domain";

/** A layer that cannot be read is listed in `unavailable` and does not hide the other. */
export async function listDatasets(): Promise<{ datasets: Dataset[]; unavailable: Layer[] }> {
  await requireView(VIEW_PERMISSIONS.catalog);
  const perLayer = await Promise.allSettled(
    LAYERS.map(async ({ layer, database }) =>
      (await getTables(database)).map((table) => toDataset(layer, database, table)),
    ),
  );
  const datasets = perLayer.flatMap((read) => (read.status === "fulfilled" ? read.value : []));
  const unavailable = LAYERS.filter((_, index) => perLayer[index].status === "rejected").map(({ layer }) => layer);
  for (const read of perLayer) {
    if (read.status === "rejected") console.error("Could not read a catalog layer", read.reason);
  }
  return { datasets: datasets.sort((a, b) => a.name.localeCompare(b.name)), unavailable };
}

/** Results of the last dbt build for one table; they require quality:view on top of the catalog. */
export type DatasetQuality =
  | { state: "restricted" | "unreadable" | "none" }
  | { state: "evaluated"; checkedAt: Date; results: DqResultRow[] };

export async function getDatasetQuality(database: string, name: string): Promise<DatasetQuality> {
  const user = await requireView(VIEW_PERMISSIONS.catalog);
  if (!hasPermission(user.permissions, VIEW_PERMISSIONS.quality)) return { state: "restricted" };
  let latest;
  try {
    latest = await getLatestQuality();
  } catch (error) {
    console.error("Could not read dataset quality", error);
    return { state: "unreadable" };
  }
  const results = latest?.results.filter((row) => row.dataset === `${database}.${name}`) ?? [];
  return latest && results.length ? { state: "evaluated", checkedAt: latest.checkedAt, results } : { state: "none" };
}

export async function getDataset(database: string, name: string): Promise<Dataset | null> {
  await requireView(VIEW_PERMISSIONS.catalog);
  const layer = LAYERS.find((candidate) => candidate.database === database);
  // Only catalog databases owned by the platform are exposed, and only names Glue could hold.
  if (!layer || !/^[a-z0-9_]{1,255}$/i.test(name)) return null;
  const table = await getTable(database, name);
  return table ? toDataset(layer.layer, database, table) : null;
}
