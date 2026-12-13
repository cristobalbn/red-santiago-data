/** Calls every declared Server Action directly, as someone who bypassed the UI and the proxy. */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SERVER_ACTIONS } from "@/config/access";
import * as admin from "@/features/admin/actions";
import * as assistant from "@/features/assistant/actions";
import * as explorer from "@/features/explorer/actions";
import * as mfa from "@/features/mfa/actions";
import * as loads from "@/features/pipelines/load-actions";
import * as quarantine from "@/features/quarantine/actions";

import { DEFAULT_ROLES, PERMISSIONS, VIEW_PERMISSIONS } from "./permissions";

const { userFromToken, touched } = vi.hoisted(() => ({ userFromToken: vi.fn(), touched: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: "token" }) }) }));
vi.mock("next/cache", () => ({ refresh: vi.fn() }));
vi.mock("@/server/audit", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/server/audit")>(),
  tryAudit: vi.fn(),
}));
vi.mock("./current-user", () => ({ userFromToken }));
vi.mock("./users", () => ({ revokeSessions: vi.fn() }));
vi.mock("@/server/db/client", () => ({ db: () => { touched("database"); throw new Error("database"); } }));
vi.mock("@/server/integrations/athena", () => ({ AthenaQueryError: class extends Error {}, runQuery: () => touched("athena") }));
vi.mock("@/server/integrations/cognito", () => ({
  CognitoUserExistsError: class extends Error {},
  inviteCognitoUser: () => touched("cognito"),
  setCognitoUserEnabled: () => touched("cognito"),
  associateTotp: () => touched("cognito"),
  verifyTotp: () => touched("cognito"),
  preferTotp: () => touched("cognito"),
}));

const rolePermissions = (name: string) => DEFAULT_ROLES.find((role) => role.name === name)!.permissions;

/** `null` is what an anonymous, inactive, roleless or revoked session resolves to. */
const profiles: Record<string, string[] | null> = {
  "no valid session": null,
  viewer: rolePermissions("viewer"),
  analyst: rolePermissions("analyst"),
  "partial area": [VIEW_PERMISSIONS.catalog],
  "area with the explorer": [PERMISSIONS.query],
  "audit and sync only": [PERMISSIONS.viewAudit, PERMISSIONS.sync],
};

const modules: Record<string, Record<string, unknown>> = {
  "features/admin/actions.ts": admin,
  "features/assistant/actions.ts": assistant,
  "features/explorer/actions.ts": explorer,
  "features/mfa/actions.ts": mfa,
  "features/pipelines/load-actions.ts": loads,
  "features/quarantine/actions.ts": quarantine,
};

const cases = Object.entries(SERVER_ACTIONS).flatMap(([file, { permission, names }]) =>
  names.flatMap((name) => Object.entries(profiles)
    .filter(([, granted]) => !granted?.includes(permission))
    .map(([profile, granted]) => ({ file, name, profile, granted }))));

describe("Server Actions refuse whoever lacks their permission", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each(cases)("$name as $profile", async ({ file, name, granted }) => {
    userFromToken.mockResolvedValue(granted && { id: "u1", roles: ["x"], permissions: granted });
    const form = new FormData();
    for (const [key, value] of Object.entries({
      email: "x@example.test", role: "admin", userId: "b71a7e8b-a4fc-4ae2-a0c2-2bf797ea0001", active: "false",
      areaId: "b71a7e8b-a4fc-4ae2-a0c2-2bf797ea0001", invitationId: "b71a7e8b-a4fc-4ae2-a0c2-2bf797ea0001",
      name: "Área", sql: "select 1",
    })) form.set(key, value);

    const action = modules[file][name] as (state: unknown, data: FormData) => Promise<{ status: string; message: string }>;
    const result = await action({ status: "idle" }, form);

    expect(result.status).toBe("error");
    expect(result.message).toMatch(/^No tienes permiso/);
    expect(touched).not.toHaveBeenCalled();
  });
});
