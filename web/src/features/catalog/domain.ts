/** Mapping from Glue Data Catalog tables to the datasets the app shows. Pure. */

export type Layer = "silver" | "gold";

export type DatasetColumn = { name: string; type: string; description: string | null };

export type Dataset = {
  layer: Layer;
  database: string;
  name: string;
  description: string | null;
  location: string | null;
  format: string;
  columns: DatasetColumn[];
  partitionKeys: string[];
  updatedAt: Date | null;
};

/** Subset of the Glue `Table` shape this module relies on. */
export type GlueTableLike = {
  Name?: string;
  Description?: string;
  Parameters?: Record<string, string>;
  UpdateTime?: Date;
  PartitionKeys?: { Name?: string }[];
  StorageDescriptor?: {
    Location?: string;
    InputFormat?: string;
    Columns?: { Name?: string; Type?: string; Comment?: string; Parameters?: Record<string, string> }[];
  };
};

export const LAYERS: { layer: Layer; database: string; title: string; summary: string }[] = [
  {
    layer: "silver",
    database: "rsd_dev_silver",
    title: "Silver",
    summary: "Datos normalizados con todas las versiones observadas (Glue + PySpark).",
  },
  {
    layer: "gold",
    database: "rsd_dev_gold",
    title: "Gold",
    summary: "Modelos analíticos e historial SCD2 construidos con dbt sobre Athena.",
  },
];

function formatOf(table: GlueTableLike): string {
  const classification = table.Parameters?.classification ?? table.Parameters?.["spark.sql.sources.provider"];
  if (classification) return classification.toLowerCase();
  return table.StorageDescriptor?.InputFormat?.toLowerCase().includes("parquet") ? "parquet" : "desconocido";
}

export function toDataset(layer: Layer, database: string, table: GlueTableLike): Dataset {
  return {
    layer,
    database,
    name: table.Name ?? "",
    description: table.Description ?? table.Parameters?.comment ?? null,
    location: table.StorageDescriptor?.Location ?? null,
    format: formatOf(table),
    columns: (table.StorageDescriptor?.Columns ?? []).map((column) => ({
      name: column.Name ?? "",
      type: column.Type ?? "",
      description: column.Comment ?? column.Parameters?.comment ?? null,
    })),
    partitionKeys: (table.PartitionKeys ?? []).map((key) => key.Name ?? "").filter(Boolean),
    updatedAt: table.UpdateTime ?? null,
  };
}
