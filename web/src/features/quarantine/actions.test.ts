import { beforeEach, describe, expect, it, vi } from "vitest";

import { launchLoadAction } from "@/features/pipelines/load-actions";
import { PERMISSIONS } from "@/server/auth/permissions";

import { decideQuarantineAction } from "./actions";
import { OperatorError } from "./server/operator";

const mocks = vi.hoisted(() => ({
  requirePermission: vi.fn(),
  sessionUserId: vi.fn(),
  tryAudit: vi.fn(),
  refresh: vi.fn(),
  getQuarantine: vi.fn(),
  invokeOperator: vi.fn(),
  operatorAvailable: vi.fn(),
}));
vi.mock("next/cache", () => ({ refresh: mocks.refresh }));
vi.mock("@/server/auth/session", () => ({
  requirePermission: mocks.requirePermission,
  sessionUserId: mocks.sessionUserId,
  ForbiddenError: class extends Error {},
}));
vi.mock("@/server/audit", () => ({ tryAudit: mocks.tryAudit }));
vi.mock("./server/queries", () => ({ getQuarantine: mocks.getQuarantine }));
vi.mock("./server/operator", async (importOriginal) => ({
  ...await importOriginal<typeof import("./server/operator")>(),
  invokeOperator: mocks.invokeOperator,
  operatorAvailable: mocks.operatorAvailable,
}));

const actor = { id: "actor-id", email: "admin@example.test" };
const idle = { status: "idle" } as const;
const reason = "Validación en terreno";
const item = { id: "route-101", status: "pending", revision: "current", approvable: true };

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

describe("audited operator actions", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.requirePermission.mockResolvedValue(actor);
    mocks.operatorAvailable.mockReturnValue(true);
    mocks.getQuarantine.mockResolvedValue({ open: [item] });
  });

  it("audits a load and sends the session actor", async () => {
    mocks.invokeOperator.mockResolvedValue({ ok: true, loadId: "load-id", runId: null });
    expect(await launchLoadAction(idle, form({ type: "routes", codes: "101, B08", reason, actor: "spoofed" }))).toMatchObject({ status: "ok" });
    expect(mocks.requirePermission).toHaveBeenCalledWith(PERMISSIONS.runLoads);
    expect(mocks.invokeOperator).toHaveBeenCalledWith({ action: "load", actor: actor.email, type: "routes", codes: ["101", "B08"], reason }, expect.anything());
    expect(mocks.tryAudit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      userId: actor.id, action: "loads.run", entityId: "load-id",
      metadata: expect.objectContaining({ reason, result: "ok" }),
    }));
  });

  it("forwards a rejection with the displayed revision and audits the operator conflict", async () => {
    mocks.getQuarantine.mockResolvedValue({ open: [{ ...item, approvable: false }] });
    mocks.invokeOperator.mockResolvedValue({ ok: false, code: "conflict", message: "Hubo un cambio." });
    expect(await decideQuarantineAction(idle, form({ caseId: item.id, revision: item.revision, decision: "reject", reason })))
      .toEqual({ status: "error", message: "Hubo un cambio." });
    expect(mocks.requirePermission).toHaveBeenCalledWith(PERMISSIONS.reviewQuarantine);
    expect(mocks.invokeOperator).toHaveBeenCalledWith({ action: "decide", caseId: item.id, revision: item.revision, decision: "reject", actor: actor.email, reason }, expect.anything());
    expect(mocks.tryAudit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      entityId: item.id, metadata: expect.objectContaining({ code: "conflict", result: "error" }),
    }));
  });

  it.each([
    { revision: "older", approvable: true, code: "conflict" },
    { revision: "current", approvable: false, code: "invalid" },
  ])("audits a refused approval before invoking Lambda ($code)", async ({ revision, approvable, code }) => {
    mocks.getQuarantine.mockResolvedValue({ open: [{ ...item, approvable }] });
    await decideQuarantineAction(idle, form({ caseId: item.id, revision, decision: "approve", reason }));
    expect(mocks.invokeOperator).not.toHaveBeenCalled();
    expect(mocks.tryAudit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      metadata: expect.objectContaining({ code, result: "error" }),
    }));
  });

  it("reports an unknown outcome and audits it without reattempting", async () => {
    mocks.invokeOperator.mockRejectedValue(new OperatorError("unknown"));
    expect(await launchLoadAction(idle, form({ type: "full", reason }))).toMatchObject({
      status: "error", message: expect.stringMatching(/resultado .* desconocido/),
    });
    expect(mocks.invokeOperator).toHaveBeenCalledTimes(1);
    expect(mocks.tryAudit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      metadata: expect.objectContaining({ code: "unknown", result: "error" }),
    }));
  });
});
