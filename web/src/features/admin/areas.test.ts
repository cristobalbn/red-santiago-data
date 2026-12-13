import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_ROLES, PERMISSIONS, VIEW_PERMISSIONS } from "@/server/auth/permissions";
import { ForbiddenError } from "@/server/auth/session";
import { loadUser } from "@/server/auth/users";
import * as schema from "@/server/db/schema";

import {
  changeRoleAction,
  createAreaAction,
  deleteAreaAction,
  discardInvitationAction,
  inviteUserAction,
  updateAreaAction,
} from "./actions";
import { createAreaSchema } from "./domain";
import { listAreas, listOpenInvitations, listUsers } from "./server/queries";

const { inviteCognitoUser, requirePermission, refresh } = vi.hoisted(() => ({
  inviteCognitoUser: vi.fn(),
  requirePermission: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("next/cache", () => ({ refresh }));
vi.mock("@/server/auth/session", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/server/auth/session")>(),
  requirePermission,
}));
vi.mock("@/server/db/client", () => ({ db: () => database }));
vi.mock("@/server/integrations/cognito", () => ({ inviteCognitoUser }));

const port = process.env.RSD_AUTH_TEST_POSTGRES_PORT;
const databaseName = `areas_${randomUUID().replaceAll("-", "")}`;
const connection = { host: "127.0.0.1", port: Number(port), user: "rsd_e2e", password: "rsd_e2e" };
const adminPool = new Pool({ ...connection, database: "rsd_e2e" });
const pool = new Pool({ ...connection, database: databaseName });
const database = drizzle(pool, { schema });
const { auditLogs, invitations, roles, userRoles, users } = schema;

let actorId: string;

function form(values: Record<string, string | readonly string[]>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) {
    for (const item of [value].flat()) data.append(key, item);
  }
  return data;
}

const idle = { status: "idle" } as const;
const create = (name: string, pages: string[] = []) => createAreaAction(idle, form({ name, pages }));
const remove = (areaId: string) => deleteAreaAction(idle, form({ areaId }));
const assign = (userId: string, role: string) => changeRoleAction(idle, form({ userId, role }));
const invite = (role: string, email = "invitee@example.test") => inviteUserAction(idle, form({ email, role }));

async function area(name = "Operaciones", pages: string[] = [VIEW_PERMISSIONS.catalog]) {
  expect((await create(name, pages)).status).toBe("ok");
  const [row] = await database.select().from(roles).where(eq(roles.name, name));
  return row;
}

function update(
  current: { id: string; name: string; permissions: string[] },
  change: { name?: string; pages?: string[] },
) {
  return updateAreaAction(idle, form({
    areaId: current.id,
    name: change.name ?? current.name,
    pages: change.pages ?? current.permissions,
    expectedName: current.name,
    expected: current.permissions,
  }));
}

async function member(email = "member@example.test") {
  const [user] = await database.insert(users).values({ email, cognitoSub: email }).returning();
  return user;
}

const actions = async () => (await database.select().from(auditLogs).orderBy(auditLogs.id)).map((row) => row.action);

describe.skipIf(!port)("analyst areas with PostgreSQL", () => {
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
    inviteCognitoUser.mockResolvedValue("cognito-invitee");
  });

  afterAll(async () => {
    try {
      await pool.end();
      await adminPool.query(`drop database if exists "${databaseName}"`);
    } finally {
      await adminPool.end();
    }
  });

  it("creates an area with exactly the marked pages, none by default", async () => {
    const empty = await area("Finanzas", []);
    expect(empty).toMatchObject({ baseRole: "analyst", permissions: [] });
    const user = await member();
    expect((await assign(user.id, empty.id)).status).toBe("ok");
    expect((await loadUser(user.id))).toMatchObject({ roles: ["Finanzas"], permissions: [] });
    expect(await actions()).toEqual(["admin.area_created", "admin.role_changed"]);
  });

  it.each([
    "admin", " Analyst ", "VIEWER", "ádmin", "A d-m.i n", "Administrador", "x", "a.", "1 Operaciones",
    "аdmin", "Ope​raciones", "a".repeat(41), "<b>",
  ])("rejects the name %j", (name) => {
    expect(createAreaSchema.safeParse({ name, pages: [] }).success).toBe(false);
  });

  it.each([[PERMISSIONS.manageUsers], [PERMISSIONS.viewAudit], [PERMISSIONS.sync], ["anything"]])(
    "never grants %s to an area",
    async (code) => {
      expect((await create("Operaciones", [code])).status).toBe("error");
      expect(await database.select().from(roles)).toHaveLength(DEFAULT_ROLES.length);
      expect(await database.select().from(auditLogs)).toMatchObject([{
        userId: actorId, action: "admin.request_failed", entity: "role", entityId: "Operaciones",
        metadata: { request: "create_area", result: "error" },
      }]);
    },
  );

  it("also refuses admin permissions in the database", async () => {
    const created = await area();
    await expect(pool.query("update roles set permissions = array['admin:users'] where id = $1", [created.id]))
      .rejects.toMatchObject({ constraint: "roles_area_not_admin_ck" });
  });

  it("keeps names unique ignoring case, accents and separators, also under concurrency", async () => {
    const results = await Promise.all([create("Operación"), create("operacion"), create("OPERA-CIÓN")]);
    expect(results.map((result) => result.status).sort()).toEqual(["error", "error", "ok"]);
    const finance = await area("Finanzas");
    const taken = (await database.select().from(roles)).find((role) => role.id !== finance.id && role.baseRole)!;
    expect((await update(finance, { name: taken.name.toUpperCase() })).status).toBe("error");
  });

  it("renames and edits pages, applying to the next read, and refuses a stale form", async () => {
    const created = await area();
    const user = await member();
    await assign(user.id, created.id);

    const pages = [VIEW_PERMISSIONS.routes, PERMISSIONS.query];
    expect((await update(created, { name: "Logística", pages })).status).toBe("ok");
    expect(await loadUser(user.id)).toMatchObject({ roles: ["Logística"], permissions: pages.toSorted() });

    expect((await update(created, { pages: [] })).status).toBe("error");
    expect((await loadUser(user.id))!.permissions).toEqual(pages.toSorted());
    const [entry] = await database.select().from(auditLogs).where(eq(auditLogs.action, "admin.area_updated"));
    expect(entry).toMatchObject({
      userId: actorId,
      entityId: created.id,
      metadata: { name: "Logística", previousName: "Operaciones", removed: [VIEW_PERMISSIONS.catalog] },
    });
  });

  it("never edits or deletes a default role", async () => {
    const [admin] = await database.select().from(roles).where(eq(roles.name, "admin"));
    expect((await update(admin, { name: "Operaciones", pages: [] })).status).toBe("error");
    expect((await remove(admin.id)).status).toBe("error");
    expect(await database.select().from(roles)).toHaveLength(DEFAULT_ROLES.length);
  });

  it("deletes only an area without users or open invitations", async () => {
    const created = await area();
    const user = await member();
    await assign(user.id, created.id);
    expect((await remove(created.id)).status).toBe("error");
    await assign(user.id, "viewer");

    inviteCognitoUser.mockRejectedValueOnce(new Error("timeout"));
    const logError = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await invite(created.id)).status).toBe("partial");
    logError.mockRestore();
    expect((await listOpenInvitations())[0].role).toBe("Operaciones");
    expect(await listAreas()).toMatchObject([{ users: 0, openInvitations: 1 }]);
    expect((await remove(created.id)).status).toBe("error");

    const [open] = await database.select().from(invitations);
    await discardInvitationAction(idle, form({ invitationId: open.id }));
    expect((await remove(created.id)).status).toBe("ok");
    expect(await database.select().from(invitations)).toMatchObject([{ status: "discarded", roleId: null }]);
    expect(await actions()).toContain("admin.area_deleted");
  });

  it("completes an invitation into an area", async () => {
    const created = await area();
    expect((await invite(created.id)).status).toBe("ok");
    const invitee = (await listUsers()).users.find((user) => user.email === "invitee@example.test")!;
    expect(invitee).toMatchObject({ role: "Operaciones", roleValue: created.id });
    expect((await loadUser(invitee.id))!.permissions).toEqual([VIEW_PERMISSIONS.catalog]);
  });

  it("refuses to assign or invite into a deleted area, keeping the previous role", async () => {
    const created = await area();
    const user = await member();
    await assign(user.id, "viewer");
    await remove(created.id);

    expect((await assign(user.id, created.id)).status).toBe("error");
    expect((await invite(created.id)).status).toBe("error");
    expect((await loadUser(user.id))!.roles).toEqual(["viewer"]);
    expect(inviteCognitoUser).not.toHaveBeenCalled();
  });

  it("never leaves a user without a role when deletion races an assignment", async () => {
    const user = await member();
    await assign(user.id, "viewer");
    for (let round = 0; round < 8; round++) {
      const created = await area(`Carrera ${round}`);
      const [assigned, deleted] = await Promise.all([assign(user.id, created.id), remove(created.id)]);
      expect([assigned.status, deleted.status].sort()).toEqual(["error", "ok"]);
      expect(await database.select().from(userRoles).where(eq(userRoles.userId, user.id))).toHaveLength(1);
      await assign(user.id, "viewer");
    }
  });

  it("keeps nothing if the audit cannot be written", async () => {
    const created = await area();
    const logError = vi.spyOn(console, "error").mockImplementation(() => {});
    await pool.query("alter table audit_logs add constraint reject_area check (action not like 'admin.area%') not valid");
    try {
      expect((await create("Finanzas")).status).toBe("error");
      expect((await update(created, { pages: [] })).status).toBe("error");
      expect((await remove(created.id)).status).toBe("error");
    } finally {
      logError.mockRestore();
      await pool.query("alter table audit_logs drop constraint reject_area");
    }
    expect(await listAreas()).toMatchObject([{ name: "Operaciones", permissions: [VIEW_PERMISSIONS.catalog] }]);
  });

  it("requires user management permission", async () => {
    const created = await area();
    requirePermission.mockRejectedValue(new ForbiddenError(PERMISSIONS.manageUsers));
    expect((await create("Finanzas")).status).toBe("error");
    expect((await update(created, { pages: [] })).status).toBe("error");
    expect((await remove(created.id)).status).toBe("error");
    await expect(listAreas()).rejects.toThrow(ForbiddenError);
    expect(await database.select().from(roles)).toHaveLength(DEFAULT_ROLES.length + 1);
  });
});
