import { describe, expect, it } from "vitest";

import { runOutcome } from "./domain";
import { buildPhases, type GoldEvaluation, type PhaseRun, resolveOrigin, runWindow, type SilverAttempt } from "./phases";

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

  describe("common build id (decision 035)", () => {
    const idRun: PhaseRun = { ...run, id: "sweep-B" };
    const origins = { sweepIds: ["sweep-B", "sweep-A"], lastBuild: null };
    const phasesFor = (overrides: Partial<typeof input> = {}) => buildPhases({ ...input, run: idRun, ...overrides });

    it("matches exactly by id, even when the time window points to another sweep", () => {
      // Inside sweep B's window, but built from sweep A.
      const fromA = { ...evaluation, builtFromRun: "sweep-A" };
      expect(phasesFor({ evaluations: [fromA] })[2].status).toBe("unknown");
      // Outside B's window, yet built from B.
      const fromB = { ...evaluation, builtFromRun: "sweep-B", checkedAt: new Date("2026-12-09T07:35:00Z") };
      expect(phasesFor({ evaluations: [fromB] })[2].status).toBe("success");
      const silverB = { ...attempt, builtFromRun: "sweep-B", startedAt: new Date("2026-12-09T07:31:00Z") };
      expect(phasesFor({ attempts: [silverB] })[1].status).toBe("success");
    });

    it("keeps the time window for evidence without an id", () => {
      expect(phasesFor().map(({ status }) => status)).toEqual(["success", "success", "success", "success"]);
      expect(phasesFor({ attempts: [{ ...attempt, startedAt: new Date("2026-12-06T07:31:00Z") }] })[1].status).toBe("unknown");
    });

    it("ties the publication to its sweep and flags another one", () => {
      expect(phasesFor({ publishedFrom: resolveOrigin("sweep-B", origins) })[3].status).toBe("success");
      expect(phasesFor({ publishedFrom: resolveOrigin("sweep-A", origins) })[3].status).toBe("stale");
    });

    it("does not attribute a manual rebuild to a sweep", () => {
      const lastBuild = { id: "exec-1", source: "execution" as const };
      const publishedFrom = resolveOrigin("exec-1", { sweepIds: ["sweep-B"], lastBuild });
      expect(publishedFrom).toEqual({ kind: "manual" });
      const phases = phasesFor({ publishedFrom, evaluations: [{ ...evaluation, builtFromRun: "exec-1" }] });
      expect(phases[2].status).toBe("unknown");
      expect(phases[3].status).toBe("unknown");
      expect(phases[3].summary).toContain("manual");
    });

    it("reports unknown for an id that matches no known sweep", () => {
      expect(resolveOrigin("ghost", origins)).toEqual({ kind: "unknown" });
      expect(resolveOrigin(null, origins)).toEqual({ kind: "none" });
      const phases = phasesFor({ publishedFrom: resolveOrigin("ghost", origins), evaluations: [{ ...evaluation, builtFromRun: "ghost" }] });
      expect(phases[2].status).toBe("unknown");
      expect(phases[3].status).toBe("unknown");
    });
  });
});
