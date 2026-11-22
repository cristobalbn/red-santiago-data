import { describe, expect, it } from "vitest";

import { toDataset } from "./domain";

describe("toDataset", () => {
  it("maps a dbt (Athena) table with persisted docs", () => {
    const dataset = toDataset("gold", "rsd_dev_gold", {
      Name: "dim_route",
      Description: "Historial de recorridos",
      Parameters: { classification: "parquet" },
      UpdateTime: new Date("2026-11-22T01:00:00Z"),
      StorageDescriptor: {
        Location: "s3://lake/gold/rsd_dev_gold/dim_route",
        Columns: [{ Name: "route_code", Type: "string", Comment: "Código público" }],
      },
    });
    expect(dataset).toMatchObject({
      name: "dim_route",
      description: "Historial de recorridos",
      format: "parquet",
      columns: [{ name: "route_code", type: "string", description: "Código público" }],
      partitionKeys: [],
    });
  });

  it("falls back to the table comment and Spark provider (Glue job tables)", () => {
    const dataset = toDataset("silver", "rsd_dev_silver", {
      Name: "routes",
      Parameters: { comment: "Recorridos", "spark.sql.sources.provider": "parquet" },
      StorageDescriptor: { Columns: [{ Name: "route_code", Type: "string" }] },
    });
    expect(dataset.description).toBe("Recorridos");
    expect(dataset.format).toBe("parquet");
    expect(dataset.columns[0].description).toBeNull();
  });
});
