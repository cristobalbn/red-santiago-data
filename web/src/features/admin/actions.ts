"use server";

import { eq } from "drizzle-orm";
import { refresh } from "next/cache";

import { PERMISSIONS } from "@/server/auth/permissions";
import { ForbiddenError, requirePermission } from "@/server/auth/session";
import { db } from "@/server/db/client";
import { auditLogs, roles, userRoles, users } from "@/server/db/schema";
import { inviteCognitoUser, setCognitoUserEnabled } from "@/server/integrations/cognito";

import { activeChangeSchema, inviteSchema, roleChangeSchema, selfChangeError } from "./domain";

export type AdminActionState = { status: "idle" } | { status: "ok"; message: string } | { status: "error"; message: string };

async function roleId(name: string): Promise<string> {
  const [role] = await db().select({ id: roles.id }).from(roles).where(eq(roles.name, name));
  if (!role) throw new Error(`Unknown role ${name}`);
  return role.id;
}

function failure(error: unknown, fallback: string): AdminActionState {
  if (error instanceof ForbiddenError) return { status: "error", message: "No tienes permiso para administrar usuarios." };
  const name = (error as { name?: string }).name;
  if (name === "UsernameExistsException") return { status: "error", message: "Ese correo ya tiene una cuenta." };
  console.error(fallback, error);
  return { status: "error", message: fallback };
}

export async function inviteUserAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  try {
    const actor = await requirePermission(PERMISSIONS.manageUsers);
    const input = inviteSchema.safeParse({ email: formData.get("email"), role: formData.get("role") });
    if (!input.success) return { status: "error", message: input.error.issues[0].message };

    const sub = await inviteCognitoUser(input.data.email);
    const [user] = await db()
      .insert(users)
      .values({ cognitoSub: sub, email: input.data.email })
      .returning({ id: users.id });
    await db().insert(userRoles).values({ userId: user.id, roleId: await roleId(input.data.role) });
    await db().insert(auditLogs).values({
      userId: actor.id,
      action: "admin.user_invited",
      entity: "user",
      entityId: user.id,
      metadata: { role: input.data.role },
    });
    refresh();
    return { status: "ok", message: `Invitación enviada a ${input.data.email}.` };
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

    const [target] = await db().select({ email: users.email }).from(users).where(eq(users.id, input.data.userId));
    if (!target) return { status: "error", message: "Usuario no encontrado." };

    await setCognitoUserEnabled(target.email, input.data.active);
    await db().update(users).set({ isActive: input.data.active }).where(eq(users.id, input.data.userId));
    await db().insert(auditLogs).values({
      userId: actor.id,
      action: input.data.active ? "admin.user_enabled" : "admin.user_disabled",
      entity: "user",
      entityId: input.data.userId,
    });
    refresh();
    return { status: "ok", message: input.data.active ? "Usuario activado." : "Usuario desactivado." };
  } catch (error) {
    return failure(error, "No se pudo actualizar el usuario.");
  }
}
