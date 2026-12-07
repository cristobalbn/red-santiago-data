import "server-only";

import { and, DrizzleQueryError, eq, isNotNull } from "drizzle-orm";
import { DatabaseError } from "pg";

import type { Database } from "@/server/db/client";
import { roles } from "@/server/db/schema";

import { ROLE_NAMES } from "../domain";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export const ROLE_GONE = { status: "error", message: "El rol o área ya no existe. Recarga y vuelve a elegir." } as const;

export function postgresErrorCode(error: unknown) {
  const cause = error instanceof DrizzleQueryError ? error.cause : error;
  return cause instanceof DatabaseError ? cause.code : undefined;
}

/** The role was deleted between reading and referencing it. */
export const isMissingRole = (error: unknown) => postgresErrorCode(error) === "23503";

/**
 * A default role by name, or an area by id. The lock holds off a deletion of the
 * area until the transaction that assigns it ends.
 */
export async function findAssignableRole(tx: Transaction, ref: string) {
  const isDefault = (ROLE_NAMES as string[]).includes(ref);
  const [role] = await tx
    .select({ id: roles.id, name: roles.name })
    .from(roles)
    .where(isDefault ? eq(roles.name, ref) : and(eq(roles.id, ref), isNotNull(roles.baseRole)))
    .for("key share");
  return role ?? null;
}
