import "server-only";

import { connection } from "next/server";

import { getTable, getTables } from "@/server/integrations/glue";

import { type Dataset, LAYERS, toDataset } from "../domain";

export async function listDatasets(): Promise<Dataset[]> {
  await connection();
  const perLayer = await Promise.all(
    LAYERS.map(async ({ layer, database }) =>
      (await getTables(database)).map((table) => toDataset(layer, database, table)),
    ),
  );
  return perLayer.flat().sort((a, b) => a.name.localeCompare(b.name));
}

export async function getDataset(database: string, name: string): Promise<Dataset | null> {
  await connection();
  const layer = LAYERS.find((candidate) => candidate.database === database);
  if (!layer) return null; // only catalog databases owned by the platform are exposed
  const table = await getTable(database, name);
  return table ? toDataset(layer.layer, database, table) : null;
}
