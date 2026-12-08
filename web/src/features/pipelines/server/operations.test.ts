import { beforeEach, describe, expect, it, vi } from "vitest";

import { VIEW_PERMISSIONS } from "@/server/auth/permissions";

import { getPipelineOperations } from "./operations";
import { listRecentRuns } from "./queries";

const mocks = vi.hoisted(() => ({
  requireView: vi.fn(),
  getJobRuns: vi.fn(),
  readNetworkMeta: vi.fn(),
  readQualityDocuments: vi.fn(),
  readRuns: vi.fn(),
  readRunsSnapshot: vi.fn(),
}));

vi.mock("@/server/auth/session", () => ({ requireView: mocks.requireView }));
vi.mock("@/server/integrations/glue", () => ({ getJobRuns: mocks.getJobRuns }));
vi.mock("@/server/serving", () => mocks);

const run = {
  id: "sweep",
  pipeline: "redcl_daily_sweep",
  status: "succeeded",
  trigger: "schedule",
  startedAt: "2026-12-07T07:00:00Z",
  finishedAt: "2026-12-07T07:21:00Z",
  stats: { new: 1, changed: 0, fetchErrors: 1, failedRoutes: [{ code: "101", status: "fetch_error", detail: "secret_route" }] },
  error: "secret_run",
};

describe("pipeline diagnostics", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.readRuns.mockResolvedValue([run]);
    mocks.readRunsSnapshot.mockResolvedValue({ generatedAt: run.finishedAt, runs: [run] });
    mocks.readNetworkMeta.mockResolvedValue({ builtAt: "2026-12-07T07:40:00Z" });
    mocks.getJobRuns.mockResolvedValue([
      { Id: "jr", JobRunState: "FAILED", StartedOn: new Date("2026-12-07T07:31:00Z"), ErrorMessage: "secret_glue" },
    ]);
    mocks.readQualityDocuments.mockResolvedValue([{
      invocation_id: "dbt",
      generated_at: "2026-12-07T07:35:00Z",
      results: [{
        test_id: "t", rule: "unique", test_name: "unique_key", dataset: "d", column: null,
        severity: "error", status: "fail", failures: 1, message: "secret_dbt",
      }],
    }]);
  });

  it("never returns error messages to a user without monitoring:view", async () => {
    mocks.requireView.mockResolvedValue({ permissions: [VIEW_PERMISSIONS.pipelines] });

    const operations = await getPipelineOperations();
    expect(JSON.stringify([operations, await listRecentRuns()])).not.toContain("secret_");
    expect(operations.diagnoses[0].run.stats.failedRoutes?.[0].code).toBe("101");
    expect(operations.diagnoses[0].silver?.[0].state).toBe("FAILED");
  });

  it("returns the correlated messages with monitoring:view", async () => {
    mocks.requireView.mockResolvedValue({ permissions: [VIEW_PERMISSIONS.pipelines, VIEW_PERMISSIONS.monitoring] });

    const text = JSON.stringify(await getPipelineOperations());
    for (const secret of ["secret_run", "secret_route", "secret_glue", "secret_dbt"]) expect(text).toContain(secret);
    expect(mocks.requireView).toHaveBeenCalledWith(VIEW_PERMISSIONS.pipelines);
  });

  it("keeps partial runs in the history without using them to date the last full sweep", async () => {
    mocks.requireView.mockResolvedValue({ permissions: [VIEW_PERMISSIONS.pipelines] });
    const partial = { ...run, id: "partial", scope: "partial", finishedAt: "2026-12-08T07:21:00Z" };
    mocks.readRunsSnapshot.mockResolvedValue({ generatedAt: partial.finishedAt, runs: [partial, run] });

    const { runs, phases } = await getPipelineOperations();
    expect(runs?.map(({ id }) => id)).toEqual(["partial", "sweep"]);
    expect(phases[0].at).toEqual(new Date(run.finishedAt));
  });
});
