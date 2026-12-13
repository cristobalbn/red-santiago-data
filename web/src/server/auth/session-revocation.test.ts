import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as logout } from "@/app/api/auth/logout/route";
import { setActiveAction } from "@/features/admin/actions";
import * as schema from "@/server/db/schema";

import { DEFAULT_ROLES } from "./permissions";
import { createSession, getCurrentUser } from "./session";
import { encryptToken, SESSION_COOKIE } from "./session-token";
import { upsertUserOnLogin } from "./users";

const secret = "session-revocation-tests-not-a-secret";
const jar = vi.hoisted(() => new Map<string, string>());

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
    set: (name: string, value: string) => jar.set(name, value),
    delete: (cookie: string | { name: string }) => jar.delete(typeof cookie === "string" ? cookie : cookie.name),
  }),
}));
vi.mock("next/cache", () => ({ refresh: vi.fn() }));
vi.mock("@/server/env", () => ({
  env: () => ({ APP_URL: "http://localhost", AUTH_SESSION_SECRET: secret, AUTH_DOMAIN: "http://localhost", AUTH_CLIENT_ID: "test" }),
}));
vi.mock("@/server/db/client", () => ({ db: () => database }));
vi.mock("@/server/integrations/cognito", () => ({ setCognitoUserEnabled: vi.fn() }));

const port = process.env.RSD_AUTH_TEST_POSTGRES_PORT;
const databaseName = `revocation_${randomUUID().replaceAll("-", "")}`;
const connection = { host: "127.0.0.1", port: Number(port), user: "rsd_e2e", password: "rsd_e2e" };
const adminPool = new Pool({ ...connection, database: "rsd_e2e" });
const pool = new Pool({ ...connection, database: databaseName });
const database = drizzle(pool, { schema });
const { auditLogs, roles, userRoles, users } = schema;

const member = { sub: "member", email: "member@example.test", name: null };
let memberId: string;
let adminId: string;

/** Signs in as the callback does, and returns the issued cookie. */
async function signIn(claims = member) {
  const login = (await upsertUserOnLogin(claims))!;
  await createSession({ userId: login.userId, ...claims, sv: login.sessionVersion });
  return jar.get(SESSION_COOKIE)!;
}

async function accepts(cookie: string) {
  jar.set(SESSION_COOKIE, cookie);
  return Boolean(await getCurrentUser());
}

async function signOut(cookie: string) {
  jar.set(SESSION_COOKIE, cookie);
  return logout();
}

describe.skipIf(!port)("server-side session revocation with PostgreSQL", () => {
  beforeAll(async () => {
    await adminPool.query(`create database "${databaseName}"`);
    await migrate(database, { migrationsFolder: "src/server/db/migrations" });
  });

  beforeEach(async () => {
    jar.clear();
    await pool.query("truncate audit_logs, chat_usage, invitations, user_roles, users, roles");
    const created = await database.insert(roles).values(DEFAULT_ROLES).returning();
    const roleId = (name: string) => created.find((role) => role.name === name)!.id;
    const [admin, user] = await database.insert(users).values([
      { email: "admin@example.test", cognitoSub: "admin" },
      { email: member.email, cognitoSub: member.sub },
    ]).returning();
    [adminId, memberId] = [admin.id, user.id];
    await database.insert(userRoles).values([
      { userId: adminId, roleId: roleId("admin") },
      { userId: memberId, roleId: roleId("viewer") },
    ]);
  });

  afterAll(async () => {
    try {
      await pool.end();
      await adminPool.query(`drop database if exists "${databaseName}"`);
    } finally {
      await adminPool.end();
    }
  });

  it("rejects every earlier cookie after signing out, and accepts a new sign-in", async () => {
    const first = await signIn();
    const second = await signIn();
    expect(await accepts(first)).toBe(true);

    expect((await signOut(first)).status).toBe(303);
    expect(jar.has(SESSION_COOKIE)).toBe(false);
    expect(await accepts(first)).toBe(false);
    expect(await accepts(second)).toBe(false);

    const fresh = await signIn();
    expect(await accepts(fresh)).toBe(true);
    // A revoked cookie cannot be used to sign the user out again.
    await signOut(first);
    expect(await accepts(fresh)).toBe(true);
    const logouts = await database.select().from(auditLogs).where(eq(auditLogs.action, "auth.logout"));
    expect(logouts).toMatchObject([{ userId: memberId }]);
  });

  it("keeps cookies dead after the account is deactivated and reactivated", async () => {
    const before = await signIn();
    const adminCookie = await signIn({ sub: "admin", email: "admin@example.test", name: null });
    const setActive = (active: boolean) => {
      jar.set(SESSION_COOKIE, adminCookie);
      const form = new FormData();
      form.set("userId", memberId);
      form.set("active", String(active));
      return setActiveAction({ status: "idle" }, form);
    };

    expect((await setActive(false)).status).toBe("ok");
    expect(await accepts(before)).toBe(false);
    expect((await setActive(true)).status).toBe("ok");
    expect(await accepts(before)).toBe(false);
    expect(await accepts(await signIn())).toBe(true);
    expect(await accepts(adminCookie)).toBe(true);
  });

  it("rejects a cookie issued without a session version", async () => {
    const cookie = await encryptToken({ userId: memberId, ...member }, secret, 60);
    expect(await accepts(cookie)).toBe(false);
  });

  it("keeps the cookie and reports the failure if the session cannot be revoked", async () => {
    const cookie = await signIn();
    const logError = vi.spyOn(console, "error").mockImplementation(() => {});
    await pool.query("alter table audit_logs add constraint reject_logout check (action <> 'auth.logout')");
    try {
      expect((await signOut(cookie)).status).toBe(503);
      expect(jar.get(SESSION_COOKIE)).toBe(cookie);
    } finally {
      logError.mockRestore();
      await pool.query("alter table audit_logs drop constraint reject_logout");
    }
    expect((await signOut(cookie)).status).toBe(303);
    expect(await accepts(cookie)).toBe(false);
  });
});
