"use server";

import { eq } from "drizzle-orm";
import { refresh } from "next/cache";

import { PERMISSIONS } from "@/server/auth/permissions";
import { ForbiddenError, requirePermission } from "@/server/auth/session";
import { db } from "@/server/db/client";
import { auditLogs, userRoles, users } from "@/server/db/schema";

import {
  activeChangeSchema,
  areaSchema,
  createAreaSchema,
  invitationSchema,
  inviteSchema,
  rolePermissionsSchema,
  roleChangeSchema,
  selfChangeError,
  updateAreaSchema,
} from "./domain";
import { deactivateUser, reactivateUser } from "./server/activation";
import { createArea, deleteArea, updateArea } from "./server/areas";
import { createInvitation, discardInvitation, retryInvitation } from "./server/invitations";
import { setRoleViews } from "./server/role-permissions";
import { findAssignableRole, isMissingRole, ROLE_GONE } from "./server/roles";

export type AdminActionState =
  | { status: "idle" }
  /** "partial": something changed, but not everything that was asked. */
  | { status: "ok" | "partial" | "error"; message: string };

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

export async function createAreaAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  try {
    const actor = await requirePermission(PERMISSIONS.manageUsers);
    const input = createAreaSchema.safeParse({ name: formData.get("name"), pages: formData.getAll("pages") });
    if (!input.success) return { status: "error", message: input.error.issues[0].message };
    const result = await createArea({ actorId: actor.id, ...input.data });
    refresh();
    return result;
  } catch (error) {
    return failure(error, "No se pudo crear el área.");
  }
}

export async function updateAreaAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  try {
    const actor = await requirePermission(PERMISSIONS.manageUsers);
    const input = updateAreaSchema.safeParse({
      areaId: formData.get("areaId"),
      name: formData.get("name"),
      pages: formData.getAll("pages"),
      expectedName: formData.get("expectedName"),
      expected: formData.getAll("expected"),
    });
    if (!input.success) return { status: "error", message: input.error.issues[0].message };
    const result = await updateArea({ actorId: actor.id, ...input.data });
    refresh();
    return result;
  } catch (error) {
    return failure(error, "No se pudo actualizar el área.");
  }
}

export async function deleteAreaAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  try {
    const actor = await requirePermission(PERMISSIONS.manageUsers);
    const input = areaSchema.safeParse({ areaId: formData.get("areaId") });
    if (!input.success) return { status: "error", message: "Datos inválidos." };
    const result = await deleteArea(actor.id, input.data.areaId);
    refresh();
    return result;
  } catch (error) {
    return failure(error, "No se pudo eliminar el área.");
  }
}

export async function changeRoleAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  try {
    const actor = await requirePermission(PERMISSIONS.manageUsers);
    const input = roleChangeSchema.safeParse({ userId: formData.get("userId"), role: formData.get("role") });
    if (!input.success) return { status: "error", message: "Datos inválidos." };
    const blocked = selfChangeError(actor.id, input.data.userId, { role: input.data.role });
    if (blocked) return { status: "error", message: blocked };

    const changed = await db().transaction(async (tx) => {
      // Same row lock as completing an invitation, so a user never ends up with two roles.
      await tx.select({ id: users.id }).from(users).where(eq(users.id, input.data.userId)).for("update");
      const role = await findAssignableRole(tx, input.data.role);
      if (!role) return false;
      await tx.delete(userRoles).where(eq(userRoles.userId, input.data.userId));
      await tx.insert(userRoles).values({ userId: input.data.userId, roleId: role.id });
      await tx.insert(auditLogs).values({
        userId: actor.id,
        action: "admin.role_changed",
        entity: "user",
        entityId: input.data.userId,
        metadata: { role: role.name, roleId: role.id },
      });
      return true;
    });
    refresh();
    return changed ? { status: "ok", message: "Rol actualizado." } : ROLE_GONE;
  } catch (error) {
    if (isMissingRole(error)) return ROLE_GONE;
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
