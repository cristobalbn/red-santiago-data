import "server-only";

import { and, eq, inArray, sql } from "drizzle-orm";

import { db, type Database } from "@/server/db/client";
import { auditLogs, users } from "@/server/db/schema";
import { setCognitoUserEnabled } from "@/server/integrations/cognito";

import { ACTIVATION_ACTIONS, currentOperationId, isCognitoConfirmed } from "../activation-history";

/**
 * Activation spans PostgreSQL and Cognito, which cannot commit together.
 * `users.is_active` is what every request checks, so it is turned off before
 * calling Cognito and turned on only after Cognito confirms the newest
 * operation. Each outcome is audited against its own operation.
 */

export type ActivationResult = { status: "ok" | "partial" | "error"; message: string };

type Change = { actorId: string; userId: string; email: string };
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

const GONE: ActivationResult = { status: "error", message: "El usuario ya no existe en la plataforma; no se envió a Cognito." };
const GONE_AFTER_COGNITO: ActivationResult = {
  status: "partial",
  message: "El usuario ya no existe en la plataforma. Revisa su cuenta en Cognito.",
};
const SUPERSEDED: ActivationResult = {
  status: "partial",
  message: "Una operación más reciente reemplazó a esta. Recarga para ver el estado vigente.",
};

async function record(writer: Pick<Database, "insert">, change: Change, action: string, metadata: object) {
  const [entry] = await writer
    .insert(auditLogs)
    .values({ userId: change.actorId, action, entity: "user", entityId: change.userId, metadata })
    .returning({ id: auditLogs.id });
  return entry.id;
}

/** For the outcome of a Cognito call: a failed write must not hide what already happened. */
async function tryRecord(change: Change, action: string, operation: number): Promise<boolean> {
  try {
    await record(db(), change, action, { operation });
    return true;
  } catch (error) {
    console.error(`Could not audit ${action}`, error);
    return false;
  }
}

/** Locks the user row (ordering concurrent changes) and reads its trail; null if it is gone. */
async function lockUser(tx: Transaction, userId: string) {
  const [user] = await tx.select({ isActive: users.isActive }).from(users).where(eq(users.id, userId)).for("update");
  if (!user) return null;
  const steps = await tx
    .select({ id: auditLogs.id, action: auditLogs.action, metadata: auditLogs.metadata })
    .from(auditLogs)
    .where(and(
      eq(auditLogs.entity, "user"),
      eq(auditLogs.entityId, userId),
      inArray(auditLogs.action, ACTIVATION_ACTIONS),
    ));
  return { ...user, steps };
}

/** What may be told about an operation once its outcome is stored. */
async function conclude(change: Change, operation: number, result: ActivationResult): Promise<ActivationResult> {
  try {
    const user = await db().transaction((tx) => lockUser(tx, change.userId));
    if (!user) return GONE_AFTER_COGNITO;
    if (currentOperationId(user.steps) !== operation) return SUPERSEDED;
    if (result.status === "ok" && !isCognitoConfirmed(user.steps, user.isActive)) {
      return {
        status: "partial",
        message: `${result.message} El estado en Cognito es desconocido: había otra operación en curso.`,
      };
    }
    return result;
  } catch (error) {
    console.error("Could not verify the activation outcome", error);
    return { status: "partial", message: "No se pudo comprobar el resultado. Recarga para ver el estado vigente." };
  }
}

export async function deactivateUser(change: Change): Promise<ActivationResult> {
  let operation: number | null;
  try {
    operation = await db().transaction(async (tx) => {
      const revoked = await tx
        .update(users)
        // Reactivating must not revive the sessions that existed before.
        .set({ isActive: false, sessionVersion: sql`${users.sessionVersion} + 1` })
        .where(eq(users.id, change.userId))
        .returning({ id: users.id });
      return revoked.length ? record(tx, change, "admin.user_disabled", { cognito: "pending" }) : null;
    });
  } catch (error) {
    console.error("Could not revoke local access", error);
    return {
      status: "error",
      message: "No se pudo confirmar la desactivación: el usuario podría conservar el acceso. Recarga y vuelve a intentarlo.",
    };
  }
  if (operation === null) return GONE;

  try {
    await setCognitoUserEnabled(change.email, false);
  } catch (error) {
    console.error("Cognito did not confirm the deactivation", error);
    await tryRecord(change, "admin.cognito_disable_failed", operation);
    return conclude(change, operation, {
      status: "partial",
      message: "Acceso a la plataforma revocado, pero Cognito no confirmó la baja. Reintenta la baja en Cognito.",
    });
  }

  const audited = await tryRecord(change, "admin.cognito_disabled", operation);
  return conclude(change, operation, audited
    ? { status: "ok", message: "Usuario desactivado." }
    : {
        status: "partial",
        message: "Acceso revocado y baja confirmada por Cognito, pero no quedó en la auditoría. Reintenta la baja en Cognito.",
      });
}

export async function reactivateUser(change: Change): Promise<ActivationResult> {
  let operation: number;
  try {
    const request = await db().transaction(async (tx) => {
      const user = await lockUser(tx, change.userId);
      if (!user) return GONE;
      if (user.isActive) return { status: "error", message: "El usuario ya está activo." } as const;
      return record(tx, change, "admin.user_enable_requested", {});
    });
    if (typeof request !== "number") return request;
    operation = request;
  } catch (error) {
    console.error("Could not audit the reactivation request", error);
    return { status: "error", message: "No se pudo registrar la reactivación; no se envió a Cognito." };
  }

  try {
    await setCognitoUserEnabled(change.email, true);
  } catch (error) {
    console.error("Cognito did not confirm the reactivation", error);
    await tryRecord(change, "admin.cognito_enable_failed", operation);
    return conclude(change, operation, {
      status: "partial",
      message: "Cognito no confirmó la reactivación; no se habilitó el acceso en la plataforma. Vuelve a intentarlo.",
    });
  }

  try {
    await db().transaction(async (tx) => {
      const user = await lockUser(tx, change.userId);
      // Only the newest operation may restore access.
      if (!user || currentOperationId(user.steps) !== operation) {
        await record(tx, change, "admin.cognito_enabled", { operation });
        return;
      }
      await tx.update(users).set({ isActive: true }).where(eq(users.id, change.userId));
      await record(tx, change, "admin.user_enabled", { operation });
    });
  } catch (error) {
    console.error("Could not persist the reactivation", error);
    await tryRecord(change, "admin.cognito_enabled", operation);
    return conclude(change, operation, {
      status: "partial",
      message: "Cognito habilitó la cuenta, pero no se pudo confirmar la reactivación en la plataforma. Recarga y revisa su estado.",
    });
  }
  return conclude(change, operation, { status: "ok", message: "Usuario activado." });
}
