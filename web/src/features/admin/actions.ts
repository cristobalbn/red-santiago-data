"use server";

import { eq } from "drizzle-orm";
import { refresh } from "next/cache";

import { PERMISSIONS } from "@/server/auth/permissions";
import { ForbiddenError, requirePermission } from "@/server/auth/session";
import { db } from "@/server/db/client";
import { auditLogs, roles, userRoles, users } from "@/server/db/schema";

import {
  activeChangeSchema,
  invitationSchema,
  inviteSchema,
  rolePermissionsSchema,
  roleChangeSchema,
  selfChangeError,
} from "./domain";
import { deactivateUser, reactivateUser } from "./server/activation";
import { createInvitation, discardInvitation, retryInvitation } from "./server/invitations";
import { setRoleViews } from "./server/role-permissions";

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
  console.error(fallback, error);
  return { status: "error", message: fallback };
}

export async function inviteUserAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  try {
    const actor = await requirePermission(PERMISSIONS.manageUsers);
    const input = inviteSchema.safeParse({ email: formData.get("email"), role: formData.get("role") });
    if (!input.success) return { status: "error", message: input.error.issues[0].message };

    const result = await createInvitation(actor.id, input.data.email, input.data.role);
    // Any outcome may have left an invitation to show.
    refresh();
    return result;
  } catch (error) {
    return failure(error, "No se pudo invitar al usuario.");
  }
}

async function resolveInvitation(
  formData: FormData,
  resolve: typeof retryInvitation,
  fallback: string,
): Promise<AdminActionState> {
  try {
    const actor = await requirePermission(PERMISSIONS.manageUsers);
    const input = invitationSchema.safeParse({ invitationId: formData.get("invitationId") });
    if (!input.success) return { status: "error", message: "Datos inválidos." };
    const result = await resolve(actor.id, input.data.invitationId);
    refresh();
    return result;
  } catch (error) {
    return failure(error, fallback);
  }
}

export async function retryInvitationAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  return resolveInvitation(formData, retryInvitation, "No se pudo reintentar la invitación.");
}

export async function discardInvitationAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  return resolveInvitation(formData, discardInvitation, "No se pudo descartar la invitación.");
}

export async function setRoleViewsAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  try {
    const actor = await requirePermission(PERMISSIONS.manageUsers);
    const input = rolePermissionsSchema.safeParse({
      role: formData.get("role"),
      views: formData.getAll("views"),
      expected: formData.getAll("expected"),
    });
    if (!input.success) return { status: "error", message: "Datos inválidos." };
    const result = await setRoleViews({ actorId: actor.id, ...input.data });
    refresh();
    return result;
  } catch (error) {
    return failure(error, "No se pudieron actualizar los permisos.");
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
      // Same row lock as completing an invitation, so a user never ends up with two roles.
      await tx.select({ id: users.id }).from(users).where(eq(users.id, input.data.userId)).for("update");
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

    const change = { actorId: actor.id, userId: input.data.userId, email: target.email };
    const result = await (input.data.active ? reactivateUser(change) : deactivateUser(change));
    // Any outcome may have changed the stored state.
    refresh();
    return result;
  } catch (error) {
    return failure(error, "No se pudo actualizar el usuario.");
  }
}
