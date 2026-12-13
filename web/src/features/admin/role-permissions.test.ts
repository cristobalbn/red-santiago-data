import { randomUUID } from "node:crypto";

import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_ROLES, PERMISSIONS, VIEW_PERMISSIONS } from "@/server/auth/permissions";
import { ForbiddenError } from "@/server/auth/session";
import { loadUser } from "@/server/auth/users";
import * as schema from "@/server/db/schema";

import { setRoleViewsAction } from "./actions";

const { requirePermission, refresh } = vi.hoisted(() => ({ requirePermission: vi.fn(), refresh: vi.fn() }));

vi.mock("next/cache", () => ({ refresh }));
vi.mock("@/server/auth/session", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/server/auth/session")>(),
  requirePermission,
}));
vi.mock("@/server/db/client", () => ({ db: () => database }));

const port = process.env.RSD_AUTH_TEST_POSTGRES_PORT;
const databaseName = `role_views_${randomUUID().replaceAll("-", "")}`;
const connection = { host: "127.0.0.1", port: Number(port), user: "rsd_e2e", password: "rsd_e2e" };
const adminPool = new Pool({ ...connection, database: "rsd_e2e" });
const pool = new Pool({ ...connection, database: databaseName });
const database = drizzle(pool, { schema });
const { auditLogs, roles, userRoles, users } = schema;

const allViews = Object.values(VIEW_PERMISSIONS);
let actorId: string;

function save(role: string, views: string[], expected: string[] = allViews) {
  const form = new FormData();
  form.set("role", role);
  for (const view of views) form.append("views", view);
  for (const view of expected) form.append("expected", view);
  return setRoleViewsAction({ status: "idle" }, form);
}

async function permissionsOf(name: string) {
  const all = await database.select().from(roles);
  return all.find((role) => role.name === name)!.permissions.toSorted();
}

describe.skipIf(!port)("role view permissions with PostgreSQL", () => {
  beforeAll(async () => {
    await adminPool.query(`create database "${databaseName}"`);
    await migrate(database, { migrationsFolder: "src/server/db/migrations" });
  });

  beforeEach(async () => {
    vi.resetAllMocks();
    await pool.query("truncate audit_logs, chat_usage, invitations, user_roles, users, roles");
    await database.insert(roles).values(DEFAULT_ROLES);
    const [actor] = await database.insert(users).values({ email: "operator@example.test", cognitoSub: "operator" })
      .returning({ id: users.id });
    actorId = actor.id;
    requirePermission.mockResolvedValue({ id: actorId });
  });

  afterAll(async () => {
    try {
      await pool.end();
      await adminPool.query(`drop database if exists "${databaseName}"`);
    } finally {
      await adminPool.end();
    }
  });

  it("changes only views, keeps actions, audits and applies to the next read", async () => {
    const [user] = await database.insert(users).values({ email: "a@example.test", cognitoSub: "a" }).returning();
    const analyst = (await database.select().from(roles)).find((role) => role.name === "analyst")!;
    await database.insert(userRoles).values({ userId: user.id, roleId: analyst.id });

    expect((await save("analyst", [VIEW_PERMISSIONS.catalog])).status).toBe("ok");

    const expected = [PERMISSIONS.assistant, PERMISSIONS.query, PERMISSIONS.sync, VIEW_PERMISSIONS.catalog].sort();
    expect((await loadUser(user.id))!.permissions).toEqual(expected);
    expect(await database.select().from(auditLogs)).toMatchObject([{
      userId: actorId,
      action: "admin.role_permissions_changed",
      entity: "role",
      entityId: analyst.id,
      metadata: { role: "analyst", added: [], removed: allViews.filter((v) => v !== VIEW_PERMISSIONS.catalog).sort() },
    }]);
  });

  it.each([
    ["admin", []],
    ["unknown", []],
    ["viewer", [PERMISSIONS.manageUsers]],
    ["viewer", [PERMISSIONS.query]],
    ["viewer", ["network:view", "anything"]],
  ])("rejects role %s with views %j", async (role, views) => {
    expect((await save(role, views)).status).toBe("error");
    for (const initial of DEFAULT_ROLES) expect(await permissionsOf(initial.name)).toEqual(initial.permissions.toSorted());
    expect(await database.select().from(auditLogs)).toMatchObject([{
      action: "admin.request_failed", entity: "role",
      // Only a role this form may name is stored as the target.
      entityId: role === "viewer" ? role : null,
      metadata: { request: "set_role_views", result: "error" },
    }]);
  });

  it("refuses to overwrite a change made since the form was loaded", async () => {
    const results = await Promise.all([save("viewer", [VIEW_PERMISSIONS.network]), save("viewer", [VIEW_PERMISSIONS.routes])]);
    expect(results.map((result) => result.status).sort()).toEqual(["error", "ok"]);
    expect(await permissionsOf("viewer")).toHaveLength(1);
    const trail = await database.select().from(auditLogs);
    expect(trail.map((entry) => entry.action).sort()).toEqual(["admin.request_failed", "admin.role_permissions_changed"]);
  });

  it("keeps the previous permissions if the audit cannot be written", async () => {
    const logError = vi.spyOn(console, "error").mockImplementation(() => {});
    await pool.query("alter table audit_logs add constraint reject_change check (action <> 'admin.role_permissions_changed')");
    try {
      expect((await save("viewer", [])).status).toBe("error");
    } finally {
      logError.mockRestore();
      await pool.query("alter table audit_logs drop constraint reject_change");
    }
    expect(await permissionsOf("viewer")).toEqual(allViews.toSorted());
  });

  it("requires user management permission", async () => {
    requirePermission.mockRejectedValue(new ForbiddenError(PERMISSIONS.manageUsers));
    expect((await save("viewer", [])).status).toBe("error");
    expect(requirePermission).toHaveBeenCalledExactlyOnceWith(PERMISSIONS.manageUsers);
    expect(await permissionsOf("viewer")).toEqual(allViews.toSorted());
    expect(refresh).not.toHaveBeenCalled();
  });
});
