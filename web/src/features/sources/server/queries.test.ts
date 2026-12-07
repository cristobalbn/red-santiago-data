import { describe, expect, it, vi } from "vitest";

import { listSourcesOverview } from "./queries";

const run = (id: string, pipeline: string | undefined, day: number) => ({
  id,
  pipeline,
  status: "succeeded",
  trigger: "schedule",
  startedAt: `2026-11-${String(day).padStart(2, "0")}T07:00:00Z`,
  finishedAt: null,
  stats: {},
  error: null,
});

vi.mock("@/server/auth/session", () => ({ requireView: async () => ({ permissions: [] }) }));
vi.mock("@/server/serving", () => ({
  readRunsSnapshot: async () => ({ runs: [
    // Newer runs of another pipeline must not hide or replace the sweep's own.
    ...Array.from({ length: 10 }, (_, i) => run(`other-${i}`, "other_pipeline", 28 - i)),
    run("unlabelled", undefined, 12),
    run("sweep", "redcl_daily_sweep", 11),
  ] }),
}));
vi.mock("@/config/sources", () => ({
  DATA_SOURCES: [
    { key: "redcl", pipelines: ["redcl_daily_sweep"] },
    { key: "unrelated", pipelines: [] },
  ],
}));

describe("listSourcesOverview", () => {
  it("gives each source only the runs of its own pipelines", async () => {
    const [redcl, unrelated] = await listSourcesOverview();

    expect(redcl.recentRuns?.map((r) => r.id)).toEqual(["sweep"]);
    expect(redcl.lastRun?.id).toBe("sweep");
    expect(unrelated.recentRuns).toEqual([]);
    expect(unrelated.lastRun).toBeNull();
  });
});
