import { describe, expect, it } from "vitest";

import { describeNoProblems } from "./domain";

describe("describeNoProblems", () => {
  it("reports no problems only for a successful run that lists none", () => {
    expect(describeNoProblems({ status: "succeeded", stats: { failedRoutes: [] } }).isClean).toBe(true);
  });

  it.each([
    ["there is no run", null],
    ["the run is in progress", { status: "running", stats: { failedRoutes: [] } }],
    ["the run failed", { status: "failed", stats: { failedRoutes: [] } }],
    ["the run was aborted", { status: "aborted", stats: { failedRoutes: [] } }],
    ["the run has no route detail", { status: "succeeded", stats: {} }],
  ])("is unknown when %s", (_, lastRun) => {
    const state = describeNoProblems(lastRun);
    expect(state.isClean).toBe(false);
    expect(state.message).toMatch(/^Estado desconocido/);
  });
});
