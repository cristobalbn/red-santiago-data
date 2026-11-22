import { describe, expect, it } from "vitest";

import { deriveRun, type RouteResult, type RunRecord } from "./domain";

const record: RunRecord = {
  run_id: "cf3f886c-e8e3-4e93-8d05-f06bd005e5a8",
  pipeline: "redcl_daily_sweep",
  status: "enqueued",
  started_at: "2026-11-22T04:00:00-03:00",
  routes_listed: 418,
  routes_enqueued: 3,
  routes_added: [],
  routes_removed: ["999"],
};

const result = (code: string, status: RouteResult["status"]): RouteResult => ({ code, status });
const soon = new Date("2026-11-22T04:30:00-03:00");

describe("deriveRun", () => {
  it("is running while results are missing", () => {
    expect(deriveRun(record, [result("101", "new")], false, soon).status).toBe("running");
  });

  it("succeeds when every enqueued route has a result, counting statuses", () => {
    const run = deriveRun(
      record,
      [result("101", "new"), result("102", "unchanged"), result("103", "fetch_error")],
      false,
      soon,
    );
    expect(run.status).toBe("succeeded");
    expect(run.stats).toMatchObject({ new: 1, unchanged: 1, fetchErrors: 1, routesProcessed: 3 });
    expect(run.stats.routesRemoved).toEqual(["999"]);
    expect(run.stats.failedRoutes).toEqual([{ code: "103", status: "fetch_error", detail: null }]);
    expect(run.error).toMatch(/1 recorrido/);
  });

  it("fails when every route errored", () => {
    const all = ["101", "102", "103"].map((c) => result(c, "fetch_error"));
    expect(deriveRun(record, all, false, soon).status).toBe("failed");
  });

  it("is aborted when the abort marker exists", () => {
    expect(deriveRun(record, [], true, soon).status).toBe("aborted");
  });

  it("marks stale incomplete runs as failed", () => {
    const later = new Date("2026-11-22T08:00:00-03:00");
    const run = deriveRun(record, [result("101", "new")], false, later);
    expect(run.status).toBe("failed");
    expect(run.error).toMatch(/1 de 3/);
  });

  it("falls back to routes_listed for records without routes_enqueued", () => {
    const legacy = { ...record, routes_enqueued: undefined, routes_listed: 1 };
    expect(deriveRun(legacy, [result("101", "new")], false, soon).status).toBe("succeeded");
  });
});
