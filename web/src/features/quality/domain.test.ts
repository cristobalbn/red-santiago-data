import { describe, expect, it } from "vitest";

import { dqDocumentSchema, summarize, toRows } from "./domain";

const document = dqDocumentSchema.parse({
  invocation_id: "inv-1",
  generated_at: "2026-11-22T01:30:57.073740Z",
  results: [
    { test_id: "t1", rule: "not_null", test_name: "nn", dataset: "gold.dim_route", column: "x", severity: "error", status: "pass", failures: 0 },
    { test_id: "t2", rule: "in_range", test_name: "ir", dataset: "gold.dim_stop", column: "lat", severity: "error", status: "fail", failures: 3 },
    { test_id: "t3", rule: "coords", test_name: "c", dataset: "gold.dim_stop", column: null, severity: "warn", status: "warn", failures: 2 },
  ],
});

describe("toRows", () => {
  it("maps dbt results and treats warnings as passed", () => {
    const rows = toRows(document);
    expect(rows.map((r) => [r.testId, r.passed, r.failingRows])).toEqual([
      ["t1", true, 0],
      ["t2", false, 3],
      ["t3", true, 2],
    ]);
    expect(rows[0].checkedAt.toISOString()).toBe("2026-11-22T01:30:57.073Z");
  });
});

describe("summarize", () => {
  it("computes compliance over non-skipped tests", () => {
    expect(summarize([...toRows(document), { status: "skipped" }])).toEqual({
      total: 3,
      passed: 1,
      warnings: 1,
      failed: 1,
      compliance: 2 / 3,
    });
  });

  it("handles no results", () => {
    expect(summarize([]).compliance).toBe(0);
  });
});
