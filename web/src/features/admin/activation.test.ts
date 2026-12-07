import { randomUUID } from "node:crypto";

import { asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { PERMISSIONS } from "@/server/auth/permissions";
import { ForbiddenError } from "@/server/auth/session";
import * as schema from "@/server/db/schema";

import { setActiveAction } from "./actions";
import { listUsers } from "./server/queries";

const { setCognitoUserEnabled, requirePermission, refresh } = vi.hoisted(() => ({
  setCognitoUserEnabled: vi.fn(),
  requirePermission: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("next/cache", () => ({ refresh }));
vi.mock("@/server/auth/session", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/server/auth/session")>(),
  requirePermission,
}));
vi.mock("@/server/db/client", () => ({ db: () => database }));
vi.mock("@/server/integrations/cognito", () => ({ setCognitoUserEnabled }));

const port = process.env.RSD_AUTH_TEST_POSTGRES_PORT;
const databaseName = `activation_${randomUUID().replaceAll("-", "")}`;
const connection = { host: "127.0.0.1", port: Number(port), user: "rsd_e2e", password: "rsd_e2e" };
const adminPool = new Pool({ ...connection, database: "rsd_e2e" });
const pool = new Pool({ ...connection, database: databaseName });
const database = drizzle(pool, { schema });
const { auditLogs, users } = schema;

const email = "member@example.test";
let actorId: string;
let userId: string;

function setActive(active: boolean) {
  const form = new FormData();
  form.set("userId", userId);
  form.set("active", String(active));
  return setActiveAction({ status: "idle" }, form);
}

async function isActive() {
  const [user] = await database.select().from(users).where(eq(users.id, userId));
  return user.isActive;
}

async function actions() {
  return (await database.select().from(auditLogs).orderBy(asc(auditLogs.id))).map((entry) => entry.action);
}

async function isCognitoPending() {
  return (await listUsers()).users.find((user) => user.id === userId)?.cognitoPending;
}

const rejectAudit = (action: string) =>
  pool.query(`alter table audit_logs add constraint reject_action check (action <> '${action}')`);

describe.skipIf(!port)("user activation with PostgreSQL", () => {
  beforeAll(async () => {
    await adminPool.query(`create database "${databaseName}"`);
    await migrate(database, { migrationsFolder: "src/server/db/migrations" });
  });

  beforeEach(async () => {
    vi.resetAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    await pool.query("truncate audit_logs, user_roles, users, roles");
    const [actor, member] = await database.insert(users).values([
      { email: "operator@example.test", cognitoSub: "operator" },
      { email, cognitoSub: "member" },
    ]).returning({ id: users.id });
    actorId = actor.id;
    userId = member.id;
    requirePermission.mockResolvedValue({ id: actorId });
  });

  afterEach(async () => {
    await pool.query("alter table audit_logs drop constraint if exists reject_action");
  });

  afterAll(async () => {
    try {
      await pool.end();
      await adminPool.query(`drop database if exists "${databaseName}"`);
    } finally {
      await adminPool.end();
    }
  });

  it("revokes local access before calling Cognito", async () => {
    let activeDuringCall: boolean | undefined;
    setCognitoUserEnabled.mockImplementation(async () => {
      activeDuringCall = await isActive();
    });

    expect((await setActive(false)).status).toBe("ok");
    expect(activeDuringCall).toBe(false);
    expect(setCognitoUserEnabled).toHaveBeenCalledExactlyOnceWith(email, false);
    expect(await actions()).toEqual(["admin.user_disabled", "admin.cognito_disabled"]);
    expect(await isCognitoPending()).toBe(false);
  });

  it("keeps access revoked and reports a partial result when Cognito fails, until a retry confirms", async () => {
    setCognitoUserEnabled.mockRejectedValueOnce(new Error("internal timeout details"));

    const result = await setActive(false);
    expect(result).toMatchObject({ status: "partial", message: expect.stringContaining("Cognito no confirmó") });
    expect(JSON.stringify(result)).not.toContain("internal timeout details");
    expect(await isActive()).toBe(false);
    expect(await actions()).toEqual(["admin.user_disabled", "admin.cognito_disable_failed"]);
    expect(await isCognitoPending()).toBe(true);
    expect(refresh).toHaveBeenCalled();

    expect((await setActive(false)).status).toBe("ok");
    expect(await isCognitoPending()).toBe(false);
  });

  it("leaves a pending mark if the outcome of the Cognito call is never recorded", async () => {
    await rejectAudit("admin.cognito_disabled");

    expect((await setActive(false)).status).toBe("partial");
    expect(await isActive()).toBe(false);
    expect(await isCognitoPending()).toBe(true);
  });

  it("does not claim success or touch Cognito when the local revocation cannot be audited", async () => {
    await rejectAudit("admin.user_disabled");

    expect(await setActive(false)).toMatchObject({ status: "error", message: expect.stringContaining("podría conservar") });
    expect(await isActive()).toBe(true);
    expect(setCognitoUserEnabled).not.toHaveBeenCalled();
  });

  it("reactivates only after Cognito confirms", async () => {
    await setActive(false);
    let activeDuringCall: boolean | undefined;
    setCognitoUserEnabled.mockImplementation(async () => {
      activeDuringCall = await isActive();
    });

    expect((await setActive(true)).status).toBe("ok");
    expect(activeDuringCall).toBe(false);
    expect(await isActive()).toBe(true);
    expect((await actions()).slice(-2)).toEqual(["admin.user_enable_requested", "admin.user_enabled"]);
  });

  it("stays blocked when Cognito fails to enable", async () => {
    await setActive(false);
    setCognitoUserEnabled.mockRejectedValueOnce(new Error("timeout"));

    expect(await setActive(true)).toMatchObject({ status: "partial", message: expect.stringContaining("sigue bloqueado") });
    expect(await isActive()).toBe(false);
    expect((await actions()).at(-1)).toBe("admin.cognito_enable_failed");
    expect(await isCognitoPending()).toBe(true);
  });

  it("stays blocked and says so when Cognito enables but the local write fails", async () => {
    await setActive(false);
    await rejectAudit("admin.user_enabled");

    expect(await setActive(true)).toMatchObject({ status: "partial", message: expect.stringContaining("Cognito habilitó") });
    expect(await isActive()).toBe(false);
    expect(await isCognitoPending()).toBe(true);
  });

  it("does not undo a deactivation made while a reactivation was waiting for Cognito", async () => {
    await setActive(false);
    setCognitoUserEnabled.mockImplementationOnce(async () => {
      expect((await setActive(false)).status).toBe("ok");
    });

    expect(await setActive(true)).toMatchObject({ status: "partial", message: expect.stringContaining("mientras") });
    expect(await isActive()).toBe(false);
    expect(await actions()).not.toContain("admin.user_enabled");
    expect(await isCognitoPending()).toBe(true);
  });

  it("does not call Cognito if the reactivation cannot be audited first", async () => {
    await setActive(false);
    setCognitoUserEnabled.mockClear();
    await rejectAudit("admin.user_enable_requested");

    expect((await setActive(true)).status).toBe("error");
    expect(setCognitoUserEnabled).not.toHaveBeenCalled();
    expect(await isActive()).toBe(false);
  });

  it("does not reactivate an account that is already active", async () => {
    expect((await setActive(true)).status).toBe("error");
    expect(setCognitoUserEnabled).not.toHaveBeenCalled();
    expect(await actions()).toEqual([]);
  });

  it("rejects self-deactivation and missing permission without side effects", async () => {
    requirePermission.mockResolvedValue({ id: userId });
    expect((await setActive(false)).status).toBe("error");

    requirePermission.mockRejectedValue(new ForbiddenError(PERMISSIONS.manageUsers));
    expect((await setActive(false)).status).toBe("error");

    expect(await isActive()).toBe(true);
    expect(setCognitoUserEnabled).not.toHaveBeenCalled();
    expect(await actions()).toEqual([]);
  });
});
