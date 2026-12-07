"use server";

import { DrizzleQueryError, eq, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { DatabaseError } from "pg";

import { PERMISSIONS } from "@/server/auth/permissions";
import { ForbiddenError, requirePermission } from "@/server/auth/session";
import { db } from "@/server/db/client";
import { auditLogs, roles, userRoles, users } from "@/server/db/schema";
import { inviteCognitoUser } from "@/server/integrations/cognito";

import { activeChangeSchema, inviteSchema, roleChangeSchema, selfChangeError } from "./domain";
import { deactivateUser, reactivateUser } from "./server/activation";

export type AdminActionState =
  | { status: "idle" }
  /** "partial": something changed, but not everything that was asked. */
  | { status: "ok" | "partial" | "error"; message: string };

async function roleId(name: string): Promise<string> {
  const [role] = await db().select({ id: roles.id }).from(roles).where(eq(roles.name, name));
  if (!role) throw new Error(`Unknown role ${name}`);
  return role.id;
}

function failure(error: unknown, fallback: string): AdminActionState {
  if (error instanceof ForbiddenError) return { status: "error", message: "No tienes permiso para administrar usuarios." };
  const name = (error as { name?: string }).name;
  if (name === "UsernameExistsException" || name === "AliasExistsException") {
    return { status: "error", message: "Ese correo ya tiene una cuenta. Revisa su estado antes de volver a invitar." };
  }
  console.error(fallback, error);
  return { status: "error", message: fallback };
}

function postgresErrorCode(error: unknown) {
  const cause = error instanceof DrizzleQueryError ? error.cause : error;
  return cause instanceof DatabaseError ? cause.code : undefined;
}

export async function inviteUserAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  try {
    const actor = await requirePermission(PERMISSIONS.manageUsers);
    const input = inviteSchema.safeParse({ email: formData.get("email"), role: formData.get("role") });
    if (!input.success) return { status: "error", message: input.error.issues[0].message };

    const { email, role } = input.data;
    const [existing] = await db()
      .select({ id: users.id })
      .from(users)
      .where(eq(sql`lower(${users.email})`, email))
      .limit(1);
    if (existing) return { status: "error", message: "Ese correo ya tiene una cuenta." };

    const newRoleId = await roleId(role);
    const sub = await inviteCognitoUser(email);
    const persist = () => db().transaction(async (tx) => {
      const [user] = await tx.insert(users).values({ cognitoSub: sub, email }).returning({ id: users.id });
      await tx.insert(userRoles).values({ userId: user.id, roleId: newRoleId });
      await tx.insert(auditLogs).values({
        userId: actor.id,
        action: "admin.user_invited",
        entity: "user",
        entityId: user.id,
        metadata: { role },
      });
    });

    try {
      await persist().catch((error: unknown) => {
        // Retry only when PostgreSQL explicitly aborted the transaction.
        const code = postgresErrorCode(error);
        if (code !== "40001" && code !== "40P01") throw error;
        return persist();
      });
    } catch (error) {
      console.error("Could not persist confirmed Cognito invitation", { code: postgresErrorCode(error) });
      return {
        status: "error",
        message: "Cognito creó la cuenta, pero no se pudo confirmar el alta local. Revisa su estado antes de volver a invitar.",
      };
    }

    refresh();
    return { status: "ok", message: `Invitación enviada a ${email}.` };
  } catch (error) {
    return failure(error, "No se pudo invitar al usuario.");
  }
}

export async function changeRoleAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  try {
    const actor = await requirePermission(PERMISSIONS.manageUsers);
    const input = roleChangeSchema.safeParse({ userId: formData.get("userId"), role: formData.get("role") });
    if (!input.success) return { status: "error", message: "Datos inválidos." };
    const blocked = selfChangeError(actor.id, input.data.userId, { role: input.data.role });
    if (blocked) return { status: "error", message: blocked };

    const newRoleId = await roleId(input.data.role);
    await db().transaction(async (tx) => {
      await tx.delete(userRoles).where(eq(userRoles.userId, input.data.userId));
      await tx.insert(userRoles).values({ userId: input.data.userId, roleId: newRoleId });
      await tx.insert(auditLogs).values({
        userId: actor.id,
        action: "admin.role_changed",
        entity: "user",
        entityId: input.data.userId,
        metadata: { role: input.data.role },
      });
    });
    refresh();
    return { status: "ok", message: "Rol actualizado." };
  } catch (error) {
    return failure(error, "No se pudo cambiar el rol.");
  }
}

export async function setActiveAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  try {
    const actor = await requirePermission(PERMISSIONS.manageUsers);
    const input = activeChangeSchema.safeParse({ userId: formData.get("userId"), active: formData.get("active") });
    if (!input.success) return { status: "error", message: "Datos inválidos." };
    const blocked = selfChangeError(actor.id, input.data.userId, { active: input.data.active });
    if (blocked) return { status: "error", message: blocked };

    const [target] = await db().select({ email: users.email, isActive: users.isActive }).from(users).where(eq(users.id, input.data.userId));
    if (!target) return { status: "error", message: "Usuario no encontrado." };
    if (input.data.active && target.isActive) return { status: "error", message: "El usuario ya está activo." };

    const change = { actorId: actor.id, userId: input.data.userId, email: target.email };
    const result = await (input.data.active ? reactivateUser(change) : deactivateUser(change));
    // Any outcome may have changed the stored state.
    refresh();
    return result;
  } catch (error) {
    return failure(error, "No se pudo actualizar el usuario.");
  }
}
