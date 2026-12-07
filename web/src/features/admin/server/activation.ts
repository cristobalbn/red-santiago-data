import "server-only";

import { and, eq, gt } from "drizzle-orm";

import { db, type Database } from "@/server/db/client";
import { auditLogs, users } from "@/server/db/schema";
import { setCognitoUserEnabled } from "@/server/integrations/cognito";

/**
 * Activation spans PostgreSQL and Cognito, which cannot commit together.
 * `users.is_active` is what every request checks, so it is turned off before
 * calling Cognito and turned on only after Cognito confirms. The audit trail
 * records each step, so an unfinished one stays visible.
 */

export type ActivationResult = { status: "ok" | "partial" | "error"; message: string };

type Change = { actorId: string; userId: string; email: string };
type Writer = Pick<Database, "insert">;

async function record(writer: Writer, change: Change, action: string, metadata: Record<string, string> = {}) {
  const [entry] = await writer
    .insert(auditLogs)
    .values({ userId: change.actorId, action, entity: "user", entityId: change.userId, metadata })
    .returning({ id: auditLogs.id });
  return entry.id;
}

/** For the outcome of a Cognito call: a failed write must not hide what already happened. */
async function tryRecord(change: Change, action: string): Promise<boolean> {
  try {
    await record(db(), change, action);
    return true;
  } catch (error) {
    console.error(`Could not audit ${action}`, error);
    return false;
  }
}

export async function deactivateUser(change: Change): Promise<ActivationResult> {
  try {
    await db().transaction(async (tx) => {
      await tx.update(users).set({ isActive: false }).where(eq(users.id, change.userId));
      await record(tx, change, "admin.user_disabled", { cognito: "pending" });
    });
  } catch (error) {
    console.error("Could not revoke local access", error);
    return {
      status: "error",
      message: "No se pudo confirmar la desactivación: el usuario podría conservar el acceso. Recarga y vuelve a intentarlo.",
    };
  }

  try {
    await setCognitoUserEnabled(change.email, false);
  } catch (error) {
    console.error("Cognito did not confirm the deactivation", error);
    await tryRecord(change, "admin.cognito_disable_failed");
    return {
      status: "partial",
      message: "Acceso a la plataforma revocado, pero Cognito no confirmó la baja. Reintenta la baja en Cognito.",
    };
  }

  if (!(await tryRecord(change, "admin.cognito_disabled"))) {
    return {
      status: "partial",
      message: "Acceso revocado y baja confirmada por Cognito, pero no quedó en la auditoría. Reintenta la baja en Cognito.",
    };
  }
  return { status: "ok", message: "Usuario desactivado." };
}

const lockUser = (tx: Pick<Database, "select">, userId: string) =>
  tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("update");

export async function reactivateUser(change: Change): Promise<ActivationResult> {
  let requestId: number;
  try {
    // The row lock orders this request against concurrent deactivations.
    requestId = await db().transaction(async (tx) => {
      await lockUser(tx, change.userId);
      return record(tx, change, "admin.user_enable_requested");
    });
  } catch (error) {
    console.error("Could not audit the reactivation request", error);
    return { status: "error", message: "No se pudo registrar la reactivación; no se envió a Cognito." };
  }

  try {
    await setCognitoUserEnabled(change.email, true);
  } catch (error) {
    console.error("Cognito did not confirm the reactivation", error);
    await tryRecord(change, "admin.cognito_enable_failed");
    return {
      status: "partial",
      message: "Cognito no confirmó la reactivación; el acceso a la plataforma sigue bloqueado. Vuelve a intentarlo.",
    };
  }

  try {
    const superseded = await db().transaction(async (tx) => {
      await lockUser(tx, change.userId);
      const [deactivation] = await tx
        .select({ id: auditLogs.id })
        .from(auditLogs)
        .where(and(
          eq(auditLogs.entity, "user"),
          eq(auditLogs.entityId, change.userId),
          eq(auditLogs.action, "admin.user_disabled"),
          gt(auditLogs.id, requestId),
        ))
        .limit(1);
      if (deactivation) {
        // Our enable may have reached Cognito after that deactivation did.
        await record(tx, change, "admin.cognito_disable_failed", { reason: "enable_superseded" });
        return true;
      }
      await tx.update(users).set({ isActive: true }).where(eq(users.id, change.userId));
      await record(tx, change, "admin.user_enabled");
      return false;
    });
    if (superseded) {
      return {
        status: "partial",
        message: "El usuario fue desactivado mientras se reactivaba: el acceso sigue bloqueado. Reintenta la baja en Cognito.",
      };
    }
  } catch (error) {
    console.error("Could not persist the reactivation", error);
    return {
      status: "partial",
      message: "Cognito habilitó la cuenta, pero no se pudo confirmar la reactivación en la plataforma. Recarga y revisa su estado.",
    };
  }
  return { status: "ok", message: "Usuario activado." };
}
