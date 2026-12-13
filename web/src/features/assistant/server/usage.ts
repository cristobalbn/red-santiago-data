import "server-only";

import { eq, sql } from "drizzle-orm";

import { db } from "@/server/db/client";
import { chatUsage } from "@/server/db/schema";

import { LIMITS } from "../limits";

export type Reservation = "ok" | "duplicate" | "user_limit" | "budget";

/** Calendar day in Santiago, where the limits renew. */
const today = sql`(now() at time zone 'America/Santiago')::date`;
const spent = sql`coalesce(${chatUsage.costMicroUsd}, ${chatUsage.reservedMicroUsd})`;

/**
 * Books the most a question can cost before any call is made. One transaction
 * under one lock, so concurrent questions cannot pass a limit together.
 */
export async function reserve(userId: string, requestId: string): Promise<Reservation> {
  return db().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('chat_usage'))`);
    const [used] = await tx
      .select({
        mine: sql<number>`count(*) filter (where ${chatUsage.userId} = ${userId} and ${chatUsage.day} = ${today})::int`,
        day: sql<number>`coalesce(sum(${spent}) filter (where ${chatUsage.day} = ${today}), 0)::int`,
        month: sql<number>`coalesce(sum(${spent}), 0)::int`,
      })
      .from(chatUsage)
      .where(sql`${chatUsage.day} >= date_trunc('month', ${today})`);
    if (used.mine >= LIMITS.questionsPerUserPerDay) return "user_limit";
    if (used.day + LIMITS.reservedMicroUsd > LIMITS.globalDayMicroUsd) return "budget";
    if (used.month + LIMITS.reservedMicroUsd > LIMITS.globalMonthMicroUsd) return "budget";
    const inserted = await tx
      .insert(chatUsage)
      .values({ requestId, userId, day: today, reservedMicroUsd: LIMITS.reservedMicroUsd })
      .onConflictDoNothing()
      .returning({ id: chatUsage.requestId });
    return inserted.length ? "ok" : "duplicate";
  });
}

/** Replaces the reservation by the measured cost. Without this call the reservation stands. */
export async function settle(requestId: string, costMicroUsd: number, inputTokens: number, outputTokens: number) {
  await db().update(chatUsage).set({ costMicroUsd, inputTokens, outputTokens }).where(eq(chatUsage.requestId, requestId));
}
