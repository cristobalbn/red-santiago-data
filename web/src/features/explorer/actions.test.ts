import { beforeEach, describe, expect, it, vi } from "vitest";

import { runQueryAction } from "./actions";

const { requirePermission, runQuery, values } = vi.hoisted(() => ({
  requirePermission: vi.fn(),
  runQuery: vi.fn(),
  values: vi.fn(),
}));

vi.mock("@/server/auth/session", () => ({
  ForbiddenError: class extends Error {},
  requirePermission,
}));
vi.mock("@/server/integrations/athena", () => ({
  AthenaQueryError: class extends Error {},
  runQuery,
}));
vi.mock("@/server/db/client", () => ({ db: () => ({ insert: () => ({ values }) }) }));

describe("explorer query auditing", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    requirePermission.mockResolvedValue({ id: "user" });
    runQuery.mockResolvedValue({ queryId: "query-1", bytesScanned: 100, rows: [], columns: [] });
  });

  it("reports a completed query when auditing fails without exposing its result", async () => {
    values.mockRejectedValue(new Error("database unavailable"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const form = new FormData();
    form.set("sql", "SELECT 1");

    const state = await runQueryAction({ status: "idle" }, form);

    expect(runQuery).toHaveBeenCalledOnce();
    expect(state.status).toBe("error");
    if (state.status === "error") {
      expect(state.message).toContain("La consulta se ejecutó");
      expect(state.message).toContain("otro cargo");
      expect(state.message).not.toContain("database unavailable");
    }
    expect(state).not.toHaveProperty("result");
    log.mockRestore();
  });

  it("returns the result after the audit succeeds", async () => {
    values.mockResolvedValue(undefined);
    const form = new FormData();
    form.set("sql", "SELECT 1");

    const state = await runQueryAction({ status: "idle" }, form);

    expect(values).toHaveBeenCalledOnce();
    expect(state.status).toBe("ok");
  });
});
