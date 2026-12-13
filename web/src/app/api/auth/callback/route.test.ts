import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { NextRequest } from "next/server";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { loadUser } from "@/server/auth/users";
import * as schema from "@/server/db/schema";

import { GET } from "./route";

const { authorizationCodeGrant, createSession } = vi.hoisted(() => ({
  authorizationCodeGrant: vi.fn(),
  createSession: vi.fn(),
}));

vi.mock("openid-client", () => ({ authorizationCodeGrant }));
vi.mock("@/server/auth/oidc", () => ({ oidcConfig: vi.fn(), safeReturnTo: () => "/" }));
vi.mock("@/server/auth/session", () => ({ createSession }));
vi.mock("@/server/auth/session-token", () => ({
  decryptToken: async () => ({ verifier: "verifier", state: "state", returnTo: "/" }),
  OAUTH_COOKIE: "oauth",
}));
vi.mock("@/server/env", () => ({
  env: () => ({ APP_URL: "http://localhost", BOOTSTRAP_ADMIN_EMAIL: "admin@example.test" }),
}));
vi.mock("@/server/db/client", () => ({ db: () => database }));

// Uses only the disposable local PostgreSQL service, with its own database.
const port = process.env.RSD_AUTH_TEST_POSTGRES_PORT;
const databaseName = `auth_callback_${randomUUID().replaceAll("-", "")}`;
const connection = {
  host: "127.0.0.1",
  port: Number(port),
  user: "rsd_e2e",
  password: "rsd_e2e",
  database: "rsd_e2e",
};
const adminPool = new Pool(connection);
const pool = new Pool({ ...connection, database: databaseName });
const database = drizzle(pool, { schema });
const { auditLogs, roles, userRoles, users } = schema;

const adminClaims = { sub: "bootstrap", email: "Admin@example.test", name: "Admin" };

function callback(claims = adminClaims) {
  authorizationCodeGrant.mockResolvedValue({ claims: () => claims });
  return GET(new NextRequest("http://localhost/api/auth/callback?code=fixture"));
}

describe.skipIf(!port)("OAuth callback with PostgreSQL", () => {
  beforeAll(async () => {
    await adminPool.query(`create database "${databaseName}"`);
    await migrate(database, { migrationsFolder: "src/server/db/migrations" });
  });

  beforeEach(async () => {
    vi.clearAllMocks();
    await pool.query("truncate audit_logs, chat_usage, invitations, user_roles, users, roles");
  });

  afterAll(async () => {
    try {
      await pool.end();
      await adminPool.query(`drop database if exists "${databaseName}"`);
    } finally {
      await adminPool.end();
    }
  });

  it("grants admin at creation and preserves a later demotion or role removal", async () => {
    expect((await callback()).status).toBe(307);
    const [user] = await database.select().from(users);
    expect((await loadUser(user.id))?.roles).toEqual(["admin"]);

    const [viewer] = await database.select().from(roles).where(eq(roles.name, "viewer"));
    await database.update(userRoles).set({ roleId: viewer.id }).where(eq(userRoles.userId, user.id));

    expect((await callback()).status).toBe(307);
    expect(createSession).toHaveBeenLastCalledWith({ userId: user.id, ...adminClaims, sv: 0 });
    expect((await loadUser(user.id))?.roles).toEqual(["viewer"]);

    await database.delete(userRoles).where(eq(userRoles.userId, user.id));
    expect((await callback()).status).toBe(403);
    expect(createSession).toHaveBeenCalledTimes(2);
    expect((await loadUser(user.id))?.roles).toEqual([]);
  });

  it("rejects an existing active account without granting bootstrap or issuing a session", async () => {
    const [user] = await database.insert(users).values({
      cognitoSub: adminClaims.sub,
      email: adminClaims.email,
    }).returning();

    expect((await callback()).status).toBe(403);
    expect(createSession).not.toHaveBeenCalled();
    expect((await loadUser(user.id))?.roles).toEqual([]);
    expect(await database.select().from(auditLogs)).toEqual([]);
    const [stored] = await database.select().from(users).where(eq(users.id, user.id));
    expect(stored.lastLoginAt).toBeNull();
  });

  it("registers a new non-bootstrap identity but waits for a role before issuing a session", async () => {
    const claims = { sub: "invitee", email: "invitee@example.test", name: "Invitee" };
    expect((await callback(claims)).status).toBe(403);
    expect(createSession).not.toHaveBeenCalled();
    expect(await database.select().from(auditLogs)).toEqual([]);
    const [user] = await database.select().from(users);
    expect(user).toMatchObject({ cognitoSub: claims.sub, lastLoginAt: null });

    await database.insert(roles).values({ name: "viewer" }).onConflictDoNothing();
    const [viewer] = await database.select().from(roles).where(eq(roles.name, "viewer"));
    await database.insert(userRoles).values({ userId: user.id, roleId: viewer.id });

    expect((await callback(claims)).status).toBe(307);
    expect(createSession).toHaveBeenCalledWith({ userId: user.id, ...claims, sv: 0 });
    expect((await loadUser(user.id))?.roles).toEqual(["viewer"]);
  });

  it("rejects an inactive account before opening a session or recording a successful login", async () => {
    await database.insert(users).values({
      cognitoSub: adminClaims.sub,
      email: adminClaims.email,
      isActive: false,
    });

    const response = await callback();
    expect(response.status).toBe(403);
    expect(response.cookies.get("oauth")?.value).toBe("");
    expect(createSession).not.toHaveBeenCalled();
    expect(await database.select().from(auditLogs)).toEqual([]);
    expect(await database.select().from(userRoles)).toEqual([]);
    const [user] = await database.select().from(users);
    expect(user.lastLoginAt).toBeNull();
    expect(user.isActive).toBe(false);
  });

  it("creates one account and one role assignment for concurrent callbacks", async () => {
    const responses = await Promise.all([callback(), callback()]);
    expect(responses.map((response) => response.status)).toEqual([307, 307]);
    const accounts = await database.select().from(users);
    expect(accounts).toHaveLength(1);
    expect(await database.select().from(userRoles)).toHaveLength(1);
    expect((await loadUser(accounts[0].id))?.roles).toEqual(["admin"]);
    expect(createSession.mock.calls).toEqual([
      [{ userId: accounts[0].id, ...adminClaims, sv: 0 }],
      [{ userId: accounts[0].id, ...adminClaims, sv: 0 }],
    ]);
  });

  it("retries bootstrap after a failed login transaction", async () => {
    const logError = vi.spyOn(console, "error").mockImplementation(() => {});
    await pool.query("alter table audit_logs add check (action <> 'auth.login')");
    try {
      expect((await callback()).status).toBe(400);
      expect(createSession).not.toHaveBeenCalled();
      expect(await database.select().from(users)).toEqual([]);
      expect(await database.select().from(userRoles)).toEqual([]);
    } finally {
      logError.mockRestore();
      await pool.query("alter table audit_logs drop constraint audit_logs_action_check");
    }

    expect((await callback()).status).toBe(307);
    const [user] = await database.select().from(users);
    expect((await loadUser(user.id))?.roles).toEqual(["admin"]);
  });
});
