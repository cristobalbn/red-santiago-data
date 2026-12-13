import { randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_ROLES, PERMISSIONS } from "@/server/auth/permissions";
import { ForbiddenError } from "@/server/auth/session";
import * as schema from "@/server/db/schema";

import { discardInvitationAction, inviteUserAction, retryInvitationAction } from "./actions";
import { listOpenInvitations } from "./server/queries";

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
const databaseName = `invitation_${randomUUID().replaceAll("-", "")}`;
const connection = { host: "127.0.0.1", port: Number(port), user: "rsd_e2e", password: "rsd_e2e" };
const adminPool = new Pool({ ...connection, database: "rsd_e2e" });
const pool = new Pool({ ...connection, database: databaseName });
const database = drizzle(pool, { schema });
const { auditLogs, invitations, roles, userRoles, users } = schema;

const email = "invitee@example.test";
const sub = "cognito-new-user";
const remoteUsers = new Map<string, string>();
let actorId: string;

function invite(role = "viewer") {
  const form = new FormData();
  form.set("email", email);
  form.set("role", role);
  return inviteUserAction({ status: "idle" }, form);
}

async function resolve(action: typeof retryInvitationAction, id?: string) {
  const form = new FormData();
  form.set("invitationId", id ?? (await database.select().from(invitations))[0].id);
  return action({ status: "idle" }, form);
}

const retry = (id?: string) => resolve(retryInvitationAction, id);
const discard = (id?: string) => resolve(discardInvitationAction, id);

async function grantedRoles() {
  const rows = await database.select({ name: roles.name, sub: users.cognitoSub }).from(userRoles)
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .innerJoin(users, eq(users.id, userRoles.userId));
  return rows;
}

/** The next local account write fails for good until the returned function runs. */
async function breakLocalAccount() {
  await pool.query("alter table audit_logs add constraint reject_invitation check (action <> 'admin.user_invited')");
  return () => pool.query("alter table audit_logs drop constraint reject_invitation");
}

function localInvitee() {
  return database.select().from(users).where(eq(users.email, email));
}

describe.skipIf(!port)("admin invitations with PostgreSQL", () => {
  beforeAll(async () => {
    await adminPool.query(`create database "${databaseName}"`);
    await migrate(database, { migrationsFolder: "src/server/db/migrations" });
  });

  beforeEach(async () => {
    vi.resetAllMocks();
    remoteUsers.clear();
    await pool.query("truncate audit_logs, chat_usage, invitations, user_roles, users, roles");
    await database.insert(roles).values(DEFAULT_ROLES);
    const [actor] = await database.insert(users).values({
      email: "operator@example.test",
      cognitoSub: "operator",
    }).returning({ id: users.id });
    actorId = actor.id;
    requirePermission.mockResolvedValue({ id: actorId });
    inviteCognitoUser.mockImplementation(async (address: string) => {
      if (remoteUsers.has(address)) throw Object.assign(new Error("Already exists"), { name: "UsernameExistsException" });
      remoteUsers.set(address, sub);
      return sub;
    });
  });

  afterAll(async () => {
    try {
      await pool.end();
      await adminPool.query(`drop database if exists "${databaseName}"`);
    } finally {
      await adminPool.end();
    }
  });

  it("keeps the confirmed subject when the local account fails, and retries it without calling Cognito again", async () => {
    const repair = await breakLocalAccount();
    try {
      expect(await invite()).toMatchObject({ status: "partial", message: expect.stringContaining("alta local") });
    } finally {
      await repair();
    }
    expect(await localInvitee()).toEqual([]);
    expect(await database.select().from(userRoles)).toEqual([]);
    expect(await database.select().from(invitations)).toMatchObject([
      { email, status: "open", cognitoSub: sub, problem: "local_failed" },
    ]);
    // A second invitation cannot replace the authorized role.
    expect((await invite("admin")).status).toBe("error");

    expect((await retry()).status).toBe("ok");
    expect(inviteCognitoUser).toHaveBeenCalledOnce();
    expect(await grantedRoles()).toEqual([{ name: "viewer", sub }]);
    expect(await database.select().from(invitations)).toMatchObject([{ status: "completed", problem: null }]);
    expect((await retry()).status).toBe("error");
    expect((await discard()).status).toBe("error");
  });

  it("completes the account of an invitee who signed in before the retry, matching the subject", async () => {
    const repair = await breakLocalAccount();
    try {
      await invite();
    } finally {
      await repair();
    }
    await database.insert(users).values({ email, cognitoSub: sub });

    expect((await retry()).status).toBe("ok");
    expect(await grantedRoles()).toEqual([{ name: "viewer", sub }]);
  });

  it("does not grant the role to a local account with another subject, or to a deactivated one", async () => {
    const repair = await breakLocalAccount();
    try {
      await invite("admin");
    } finally {
      await repair();
    }
    const [other] = await database.insert(users).values({ email, cognitoSub: "someone-else" }).returning();
    expect((await retry()).status).toBe("error");
    await database.update(users).set({ cognitoSub: sub, isActive: false }).where(eq(users.id, other.id));
    expect((await retry()).status).toBe("error");
    expect(await database.select().from(userRoles)).toEqual([]);
    expect(await database.select().from(invitations)).toMatchObject([{ status: "open" }]);
  });

  it("never grants access from a discarded invitation, even if Cognito answers afterwards", async () => {
    inviteCognitoUser.mockImplementationOnce(async () => {
      expect((await discard()).status).toBe("ok");
      return sub;
    });
    expect((await invite("admin")).status).toBe("error");
    expect(await localInvitee()).toEqual([]);
    expect(await database.select().from(userRoles)).toEqual([]);
    expect(await database.select().from(invitations)).toMatchObject([{ status: "discarded", cognitoSub: null }]);
    expect((await retry()).status).toBe("error");
    expect(inviteCognitoUser).toHaveBeenCalledOnce();
  });

  it("calls Cognito once for concurrent invitations of the same email", async () => {
    const results = await Promise.all([invite("viewer"), invite("admin")]);
    expect(results.map((result) => result.status).sort()).toEqual(["error", "ok"]);
    expect(inviteCognitoUser).toHaveBeenCalledOnce();
    expect(await grantedRoles()).toHaveLength(1);
  });

  it("does not invite an account that appears after the first check", async () => {
    let pending!: ReturnType<typeof invite>;
    await database.transaction(async (tx) => {
      // Holds the invitation between its first check and its insert.
      await tx.select().from(roles).where(eq(roles.name, "viewer")).for("update");
      pending = invite("viewer");
      await vi.waitFor(async () => {
        const { rows } = await database.execute(sql`select 1 from pg_stat_activity where wait_event_type = 'Lock'`);
        expect(rows.length).toBeGreaterThan(0);
      });
      await database.insert(users).values({ cognitoSub: sub, email: "invitee@example.test" });
    });

    expect((await pending).status).toBe("error");
    expect(inviteCognitoUser).not.toHaveBeenCalled();
    expect(await database.select().from(invitations)).toEqual([]);
  });

  it("grants one role once when retries run at the same time", async () => {
    const repair = await breakLocalAccount();
    try {
      await invite();
    } finally {
      await repair();
    }
    const results = await Promise.all([retry(), retry()]);
    expect(results.map((result) => result.status).sort()).toEqual(["error", "ok"]);
    expect(await grantedRoles()).toEqual([{ name: "viewer", sub }]);
  });

  it("retries when Cognito never created the user, using the subject of the new call", async () => {
    inviteCognitoUser.mockRejectedValueOnce(new Error("Connection refused"));
    expect((await invite()).status).toBe("partial");
    expect(await localInvitee()).toEqual([]);

    expect((await retry()).status).toBe("ok");
    expect(await grantedRoles()).toEqual([{ name: "viewer", sub }]);
  });

  it("does not call Cognito for an unconfirmed invitation whose email already signed in", async () => {
    inviteCognitoUser.mockRejectedValueOnce(new Error("Timed out"));
    await invite("admin");
    await database.insert(users).values({ email, cognitoSub: "unproven" });

    expect((await retry()).status).toBe("error");
    expect(inviteCognitoUser).toHaveBeenCalledOnce();
    expect(await database.select().from(userRoles)).toEqual([]);
  });

  it("retries an aborted PostgreSQL transaction using the same confirmed Cognito subject", async () => {
    await pool.query(`
      create sequence invite_attempt;
      create function fail_first_invite() returns trigger language plpgsql as $$
      begin
        if nextval('invite_attempt') = 1 then
          raise exception 'test serialization failure' using errcode = '40001';
        end if;
        return new;
      end;
      $$;
      create trigger fail_first_invite before insert on audit_logs
      for each row when (new.action = 'admin.user_invited') execute function fail_first_invite();
    `);
    const logError = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect((await invite()).status).toBe("ok");
    } finally {
      logError.mockRestore();
      await pool.query("drop trigger fail_first_invite on audit_logs; drop function fail_first_invite(); drop sequence invite_attempt");
    }

    expect(inviteCognitoUser).toHaveBeenCalledExactlyOnceWith(email);
    const [user] = await localInvitee();
    expect(user.cognitoSub).toBe(sub);
    const [viewer] = await database.select().from(roles).where(eq(roles.name, "viewer"));
    expect(await database.select().from(userRoles)).toMatchObject([{ userId: user.id, roleId: viewer.id }]);
    expect(await database.select().from(auditLogs).orderBy(auditLogs.id)).toMatchObject([
      { userId: actorId, action: "admin.invitation_requested", metadata: { role: "viewer" } },
      { userId: actorId, action: "admin.user_invited", entityId: user.id, metadata: { role: "viewer" } },
    ]);
  });

  it("never binds a pre-existing remote identity to the requested role", async () => {
    remoteUsers.set(email, "unrelated-identity");
    expect((await invite("admin")).status).toBe("partial");
    expect((await retry()).status).toBe("partial");
    expect(await localInvitee()).toEqual([]);
    expect(await database.select().from(userRoles)).toEqual([]);
    expect(await database.select().from(invitations)).toMatchObject([
      { status: "open", cognitoSub: null, problem: "already_exists" },
    ]);
  });

  it("leaves an existing local account untouched even if the email casing differs", async () => {
    const [user] = await database.insert(users).values({ email: email.toUpperCase(), cognitoSub: "existing" }).returning();
    const [viewer] = await database.select().from(roles).where(eq(roles.name, "viewer"));
    await database.insert(userRoles).values({ userId: user.id, roleId: viewer.id });

    expect((await invite("admin")).status).toBe("error");
    expect(inviteCognitoUser).not.toHaveBeenCalled();
    expect(await database.select().from(userRoles)).toMatchObject([{ userId: user.id, roleId: viewer.id }]);
    expect(await database.select().from(auditLogs)).toMatchObject([{
      action: "admin.request_failed", entity: "invitation", entityId: email,
      metadata: { request: "invite_user", result: "error", reason: "Ese correo ya tiene una cuenta." },
    }]);
  });

  it("leaves an ambiguous remote result unresolved", async () => {
    inviteCognitoUser.mockImplementationOnce(async () => {
      remoteUsers.set(email, sub);
      throw new Error("Timed out after sending request");
    });
    const logError = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect((await invite()).status).toBe("partial");
      expect((await invite("admin")).status).toBe("error");
      expect((await retry()).status).toBe("partial");
    } finally {
      logError.mockRestore();
    }
    expect(remoteUsers.get(email)).toBe(sub);
    expect(await localInvitee()).toEqual([]);
    expect(await database.select().from(userRoles)).toEqual([]);
    expect(await database.select().from(invitations)).toMatchObject([{ status: "open", cognitoSub: null }]);
  });

  it("checks role availability before attempting to create the remote user", async () => {
    await database.delete(roles).where(eq(roles.name, "viewer"));
    const logError = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect((await invite()).status).toBe("error");
    } finally {
      logError.mockRestore();
    }
    expect(inviteCognitoUser).not.toHaveBeenCalled();
    expect(await localInvitee()).toEqual([]);
  });

  it("lists open invitations, flagging only emails that have a local account", async () => {
    inviteCognitoUser.mockRejectedValueOnce(new Error("Timed out"));
    const logError = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await invite();
    } finally {
      logError.mockRestore();
    }
    expect(await listOpenInvitations()).toMatchObject([
      { email, role: "viewer", problem: "no_confirmation", confirmed: false, hasLocalAccount: false },
    ]);
    await database.insert(users).values({ email, cognitoSub: "unproven" });
    expect(await listOpenInvitations()).toMatchObject([{ hasLocalAccount: true }]);
  });

  it("requires user management permission to retry or discard", async () => {
    inviteCognitoUser.mockRejectedValueOnce(new Error("Timed out"));
    const logError = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await invite();
    } finally {
      logError.mockRestore();
    }
    requirePermission.mockRejectedValue(new ForbiddenError(PERMISSIONS.manageUsers));
    expect((await retry()).status).toBe("error");
    expect((await discard()).status).toBe("error");
    expect(inviteCognitoUser).toHaveBeenCalledOnce();
    expect(await database.select().from(invitations)).toMatchObject([{ status: "open" }]);
  });

  it("requires user management permission before any invitation side effects", async () => {
    requirePermission.mockRejectedValue(new ForbiddenError(PERMISSIONS.manageUsers));
    expect((await invite("admin")).status).toBe("error");
    expect(requirePermission).toHaveBeenCalledExactlyOnceWith(PERMISSIONS.manageUsers);
    expect(inviteCognitoUser).not.toHaveBeenCalled();
    expect(await localInvitee()).toEqual([]);
    expect(await database.select().from(userRoles)).toEqual([]);
    expect(refresh).not.toHaveBeenCalled();
  });
});
