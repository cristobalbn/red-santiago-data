import { randomUUID } from "node:crypto";
import path from "node:path";

import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import * as schema from "@/server/db/schema";

import { LIMITS } from "../limits";
import { reserve, settle } from "./usage";

const port = process.env.RSD_AUTH_TEST_POSTGRES_PORT;
const databaseName = `usage_${randomUUID().replaceAll("-", "")}`;
const connection = { host: "127.0.0.1", port: Number(port), user: "rsd_e2e", password: "rsd_e2e" };
const adminPool = new Pool({ ...connection, database: "rsd_e2e" });
const pool = new Pool({ ...connection, database: databaseName, max: 10 });
const database = drizzle(pool, { schema });

vi.mock("@/server/db/client", () => ({ db: () => database }));

describe.skipIf(!port)("assistant limits with PostgreSQL", () => {
  let userId: string;

  beforeAll(async () => {
    await adminPool.query(`create database ${databaseName}`);
    await migrate(database, { migrationsFolder: path.resolve(__dirname, "../../../server/db/migrations") });
    [{ userId }] = await database.insert(schema.users).values({ cognitoSub: "s", email: "a@example.test" }).returning({ userId: schema.users.id });
  });

  afterAll(async () => {
    await pool.end();
    try {
      await adminPool.query(`drop database ${databaseName} with (force)`);
    } finally {
      await adminPool.end();
    }
  });

  beforeEach(async () => {
    await database.delete(schema.chatUsage);
  });

  const many = (count: number, user = userId) => Promise.all(Array.from({ length: count }, () => reserve(user, randomUUID())));

  it("never lets concurrent questions pass the daily limit of a person", async () => {
    const results = await many(LIMITS.questionsPerUserPerDay + 10);
    expect(results.filter((result) => result === "ok")).toHaveLength(LIMITS.questionsPerUserPerDay);
    expect(results.filter((result) => result === "user_limit")).toHaveLength(10);
  });

  it("books a question only once", async () => {
    const id = randomUUID();
    expect(await reserve(userId, id)).toBe("ok");
    expect(await reserve(userId, id)).toBe("duplicate");
  });

  async function spend(costMicroUsd: number, when = sql`(now() at time zone 'America/Santiago')::date`) {
    await database.insert(schema.chatUsage).values({ requestId: randomUUID(), day: when, reservedMicroUsd: LIMITS.reservedMicroUsd, costMicroUsd });
  }

  it("stops everyone at the daily budget, counting reservations that were never settled", async () => {
    await spend(LIMITS.globalDayMicroUsd - LIMITS.reservedMicroUsd);
    expect(await reserve(userId, randomUUID())).toBe("ok");
    expect(await reserve(userId, randomUUID())).toBe("budget");
  });

  it("stops at the monthly budget and forgets earlier months", async () => {
    await spend(LIMITS.globalMonthMicroUsd, sql`date_trunc('month', (now() at time zone 'America/Santiago'))::date - 1`);
    expect(await reserve(userId, randomUUID())).toBe("ok");
    // Another day of this month, so only the monthly limit can apply (the 1st has no other day).
    const santiago = sql`(now() at time zone 'America/Santiago')::date`;
    await spend(LIMITS.globalMonthMicroUsd, sql`greatest(date_trunc('month', ${santiago})::date, ${santiago} - 1)`);
    expect(await reserve(userId, randomUUID())).toBe("budget");
  });

  it("charges the measured cost once it is known", async () => {
    const id = randomUUID();
    await reserve(userId, id);
    await settle(id, 77, 1000, 100);
    const [row] = await database.select().from(schema.chatUsage);
    expect(row).toMatchObject({ costMicroUsd: 77, inputTokens: 1000, outputTokens: 100 });
  });
});
