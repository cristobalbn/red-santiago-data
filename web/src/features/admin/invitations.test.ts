import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_ROLES, PERMISSIONS } from "@/server/auth/permissions";
import { ForbiddenError } from "@/server/auth/session";
import * as schema from "@/server/db/schema";

import { inviteUserAction } from "./actions";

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
const { auditLogs, roles, userRoles, users } = schema;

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
    await pool.query("truncate audit_logs, user_roles, users, roles");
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

  it("rolls back local writes after a permanent audit failure and refuses to bind the duplicate", async () => {
    const logError = vi.spyOn(console, "error").mockImplementation(() => {});
    await pool.query("alter table audit_logs add constraint reject_invitation check (action <> 'admin.user_invited')");
    try {
      expect(await invite()).toMatchObject({ status: "error", message: expect.stringContaining("alta local") });
      expect(remoteUsers.get(email)).toBe(sub);
    } finally {
      logError.mockRestore();
      await pool.query("alter table audit_logs drop constraint reject_invitation");
    }

    expect(await invite("admin")).toMatchObject({ status: "error" });
    expect(await localInvitee()).toEqual([]);
    expect(await database.select().from(userRoles)).toEqual([]);
    expect(await database.select().from(auditLogs)).toEqual([]);
    expect(refresh).not.toHaveBeenCalled();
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
      for each row execute function fail_first_invite();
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
    expect(await database.select().from(auditLogs)).toMatchObject([
      { userId: actorId, action: "admin.user_invited", entityId: user.id, metadata: { role: "viewer" } },
    ]);
  });

  it("never binds a pre-existing remote identity to the requested role", async () => {
    remoteUsers.set(email, "unrelated-identity");
    expect((await invite("admin")).status).toBe("error");
    expect(await localInvitee()).toEqual([]);
    expect(await database.select().from(userRoles)).toEqual([]);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("leaves an existing local account untouched even if the email casing differs", async () => {
    const [user] = await database.insert(users).values({ email: email.toUpperCase(), cognitoSub: "existing" }).returning();
    const [viewer] = await database.select().from(roles).where(eq(roles.name, "viewer"));
    await database.insert(userRoles).values({ userId: user.id, roleId: viewer.id });

    expect((await invite("admin")).status).toBe("error");
    expect(inviteCognitoUser).not.toHaveBeenCalled();
    expect(await database.select().from(userRoles)).toMatchObject([{ userId: user.id, roleId: viewer.id }]);
    expect(await database.select().from(auditLogs)).toEqual([]);
  });

  it("leaves an ambiguous remote result unresolved", async () => {
    inviteCognitoUser.mockImplementationOnce(async () => {
      remoteUsers.set(email, sub);
      throw new Error("Timed out after sending request");
    });
    const logError = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect((await invite()).status).toBe("error");
      expect((await invite("admin")).status).toBe("error");
    } finally {
      logError.mockRestore();
    }
    expect(remoteUsers.get(email)).toBe(sub);
    expect(await localInvitee()).toEqual([]);
    expect(await database.select().from(userRoles)).toEqual([]);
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
