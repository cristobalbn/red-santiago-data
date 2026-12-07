import { describe, expect, it } from "vitest";

import { runOutcome } from "./domain";
import { buildPhases, type GoldEvaluation, type PhaseRun, runWindow, type SilverAttempt } from "./phases";

const run: PhaseRun = {
  status: "succeeded",
  startedAt: new Date("2026-12-07T07:00:00Z"),
  finishedAt: new Date("2026-12-07T07:21:00Z"),
  stats: { new: 1, changed: 1, fetchErrors: 0, contractErrors: 0, routesEnqueued: 5, routesProcessed: 5 },
};
const attempt: SilverAttempt = { id: "jr", state: "SUCCEEDED", startedAt: new Date("2026-12-07T07:31:00Z"), error: null };
const evaluation: GoldEvaluation = {
  invocationId: "dbt", checkedAt: new Date("2026-12-07T07:35:00Z"), total: 10, failed: 0, warnings: 1, skipped: 0, errors: [],
};
const input: Parameters<typeof buildPhases>[0] = {
  run,
  attempts: [attempt],
  evaluations: [evaluation],
  builtAt: new Date("2026-12-07T07:40:00Z"),
  now: Date.parse("2026-12-07T12:00:00Z"),
};
const statuses = (overrides: Partial<typeof input> = {}) => buildPhases({ ...input, ...overrides }).map(({ status }) => status);

describe("pipeline phases", () => {
  it("reports success only with evidence for each phase", () => {
    expect(statuses()).toEqual(["success", "success", "success", "success"]);
    expect(statuses({ attempts: [], evaluations: [], builtAt: null })).toEqual(["success", "unknown", "unknown", "unknown"]);
  });

  it("keeps the readable phases when other reads fail", () => {
    expect(statuses({ attempts: null })).toEqual(["success", "unknown", "success", "success"]);
    expect(statuses({ evaluations: null, builtAt: undefined })).toEqual(["success", "success", "unknown", "unknown"]);
    expect(statuses({ run: undefined })).toEqual(["unknown", "unknown", "unknown", "unknown"]);
  });

  it("tells a partial sweep apart from a clean one", () => {
    const partial = { ...run, stats: { ...run.stats, fetchErrors: 2 } };
    expect(statuses({ run: partial })[0]).toBe("partial");
    expect(runOutcome(partial)).toBe("partial");
    expect(runOutcome(run)).toBe("succeeded");
  });

  it("marks failures downstream without claiming a clean publication", () => {
    expect(statuses({ attempts: [{ ...attempt, state: "FAILED" }], evaluations: [] }))
      .toEqual(["success", "failed", "skipped", "partial"]);
    expect(statuses({ evaluations: [{ ...evaluation, failed: 1 }] })).toEqual(["success", "success", "failed", "partial"]);
  });

  it("skips Silver and Gold only when the sweep found no changes", () => {
    const unchanged = { ...run, stats: { ...run.stats, new: 0, changed: 0 } };
    expect(statuses({ run: unchanged, attempts: [], evaluations: [] })).toEqual(["success", "skipped", "skipped", "success"]);
  });

  it("flags old data as stale", () => {
    expect(statuses({ now: Date.parse("2026-12-12T00:00:00Z") })).toEqual(["stale", "success", "success", "stale"]);
    expect(statuses({ builtAt: new Date("2026-12-06T07:40:00Z") })[3]).toBe("stale");
  });

  it("does not match evidence from outside the sweep window", () => {
    expect(statuses({ attempts: [{ ...attempt, startedAt: new Date("2026-12-06T07:31:00Z") }] })[1]).toBe("unknown");
    expect(runWindow(run, new Date("2026-12-07T07:10:00Z")).to).toEqual(new Date("2026-12-07T07:10:00Z"));
    expect(runWindow(run).to).toEqual(new Date("2026-12-08T07:00:00Z"));
  });

  it("does not keep an unclosed sweep as running forever", () => {
    expect(statuses({ run: { ...run, status: "running", finishedAt: null } })[0]).toBe("unknown");
  });
});
