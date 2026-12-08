/** What the audit trail keeps of a request that does not complete. */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PERMISSIONS } from "@/server/auth/permissions";
import { ForbiddenError } from "@/server/auth/session";

import {
  changeRoleAction,
  createAreaAction,
  deleteAreaAction,
  discardInvitationAction,
  inviteUserAction,
  setRoleViewsAction,
} from "./actions";

const { requirePermission, sessionUserId, tryAudit, touched } = vi.hoisted(() => ({
  requirePermission: vi.fn(),
  sessionUserId: vi.fn(),
  tryAudit: vi.fn(),
  touched: vi.fn(),
}));

vi.mock("next/cache", () => ({ refresh: vi.fn() }));
vi.mock("@/server/audit", () => ({ tryAudit }));
vi.mock("@/server/auth/session", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/server/auth/session")>(),
  requirePermission,
  sessionUserId,
}));
vi.mock("@/server/db/client", () => ({ db: () => { touched(); throw new Error("database"); } }));
vi.mock("@/server/integrations/cognito", () => ({ inviteCognitoUser: touched, setCognitoUserEnabled: touched }));

const idle = { status: "idle" } as const;
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};
const junk = "<script>password=hunter2</script>";
const id = "b71a7e8b-a4fc-4ae2-a0c2-2bf797ea0001";

describe("audit of administrative requests", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requirePermission.mockResolvedValue({ id: "actor" });
  });

  it.each([
    ["invite", inviteUserAction, { email: junk, role: "viewer" }],
    ["role views", setRoleViewsAction, { role: junk }],
    ["new area", createAreaAction, { name: junk }],
    ["area removal", deleteAreaAction, { areaId: junk }],
    ["discard", discardInvitationAction, { invitationId: junk }],
    ["role change", changeRoleAction, { userId: junk, role: "viewer" }],
  ])("stores no target that did not validate: %s", async (_case, action, values) => {
    expect((await action(idle, form(values))).status).toBe("error");

    expect(tryAudit).toHaveBeenCalledWith(expect.objectContaining({ userId: "actor", entityId: null }));
    expect(JSON.stringify(tryAudit.mock.calls)).not.toContain("hunter2");
  });

  it("records who was refused, what for and a fixed reason", async () => {
    requirePermission.mockRejectedValue(new ForbiddenError(PERMISSIONS.manageUsers));
    sessionUserId.mockResolvedValue("intruder");

    expect((await changeRoleAction(idle, form({ userId: id, role: "admin" }))).status).toBe("error");

    expect(tryAudit.mock.calls).toEqual([[{
      userId: "intruder", action: "admin.request_failed", entity: "user", entityId: id,
      metadata: { request: "change_role", result: "error", reason: "Sin permiso." },
    }]]);
    expect(touched).not.toHaveBeenCalled();
  });

  it("records nothing for a caller it cannot identify", async () => {
    requirePermission.mockRejectedValue(new ForbiddenError(PERMISSIONS.manageUsers));
    sessionUserId.mockResolvedValue(null);

    await changeRoleAction(idle, form({ userId: id, role: "admin" }));
    expect(tryAudit).not.toHaveBeenCalled();
  });
});
