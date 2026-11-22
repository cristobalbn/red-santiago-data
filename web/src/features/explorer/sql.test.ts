import { describe, expect, it } from "vitest";

import { checkReadOnlySql, estimateCostUsd } from "./sql";

describe("checkReadOnlySql", () => {
  it.each([
    "SELECT * FROM rsd_dev_gold.dim_route",
    "with x as (select 1) select * from x;",
    "select 'drop table' as txt",
    "select \"update\" from t -- delete me",
  ])("accepts read-only query: %s", (sql) => {
    expect(checkReadOnlySql(sql).ok).toBe(true);
  });

  it.each([
    ["", /Escribe/],
    ["DROP TABLE rsd_dev_gold.dim_route", /lectura/],
    ["select 1; drop table x", /una sentencia/],
    ["with x as (select 1) insert into t select * from x", /INSERT/],
    ["select * from t /* ok */ ; select 2", /una sentencia/],
    ["CREATE TABLE t AS SELECT 1", /lectura/],
    ["select 1 from t where x in (unload)", /UNLOAD/],
  ])("rejects %s", (sql, message) => {
    const result = checkReadOnlySql(sql);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(message);
  });

  it("strips a trailing semicolon", () => {
    expect(checkReadOnlySql("select 1;")).toEqual({ ok: true, sql: "select 1" });
  });
});

describe("estimateCostUsd", () => {
  it("applies the 10 MB minimum", () => {
    expect(estimateCostUsd(0)).toBeCloseTo(estimateCostUsd(10 * 1024 * 1024));
  });
  it("charges USD 5 per TB", () => {
    expect(estimateCostUsd(1024 ** 4)).toBeCloseTo(5);
  });
});
