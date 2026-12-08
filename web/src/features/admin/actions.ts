"use server";

import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import type { z } from "zod";

import { tryAudit } from "@/server/audit";
import { PERMISSIONS } from "@/server/auth/permissions";
import { ForbiddenError, requirePermission, sessionUserId } from "@/server/auth/session";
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

type Request = {
  /** Stored when the request does not complete. */
  request: string;
  entity: "user" | "invitation" | "role";
  /** The form field naming the target, stored only if `valid` accepts it. */
  field: string;
  valid: z.ZodType<string>;
  fallback: string;
};

/**
 * Authorizes and runs an administrative change. Each change audits its own
 * success where it commits; whatever is refused, rejected, fails or stays partial
 * is audited here, with who asked, for what and why.
 */
async function administer(
  formData: FormData,
  { request, entity, field, valid, fallback }: Request,
  run: (actorId: string) => Promise<AdminActionState>,
): Promise<AdminActionState> {
  let actorId: string | null = null;
  let refused = false;
  let result: AdminActionState;
  try {
    actorId = (await requirePermission(PERMISSIONS.manageUsers)).id;
    result = await run(actorId);
  } catch (error) {
    result = failure(error, fallback);
    refused = error instanceof ForbiddenError;
    // The proxy answers 404 before this (decision 028); here the permission changed on the way.
    if (refused) actorId ??= await sessionUserId();
  }
  if (actorId && (result.status === "error" || result.status === "partial")) {
    // A direct caller may send anything, not only the form: never store what did not validate.
    const target = valid.safeParse(formData instanceof FormData ? formData.get(field) : null);
    await tryAudit({
      userId: actorId,
      action: "admin.request_failed",
      entity,
      entityId: target.success ? target.data : null,
      // Every message is written here or in the schemas; none repeats the input.
      metadata: { request, result: result.status, reason: refused ? "Sin permiso." : result.message },
    });
  }
  return result;
}

export async function inviteUserAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const request = { request: "invite_user", entity: "invitation", field: "email", valid: inviteSchema.shape.email, fallback: "No se pudo invitar al usuario." } as const;
  return administer(formData, request, async (actorId) => {
    const input = inviteSchema.safeParse({ email: formData.get("email"), role: formData.get("role") });
    if (!input.success) return { status: "error", message: input.error.issues[0].message };

    const result = await createInvitation(actorId, input.data.email, input.data.role);
    // Any outcome may have left an invitation to show.
    refresh();
    return result;
  });
}

async function resolveInvitation(
  formData: FormData,
  resolve: typeof retryInvitation,
  request: string,
  fallback: string,
): Promise<AdminActionState> {
  return administer(formData, { request, entity: "invitation", field: "invitationId", valid: invitationSchema.shape.invitationId, fallback }, async (actorId) => {
    const input = invitationSchema.safeParse({ invitationId: formData.get("invitationId") });
    if (!input.success) return { status: "error", message: "Datos inválidos." };
    const result = await resolve(actorId, input.data.invitationId);
    refresh();
    return result;
  });
}

export async function retryInvitationAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  return resolveInvitation(formData, retryInvitation, "retry_invitation", "No se pudo reintentar la invitación.");
}

export async function discardInvitationAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  return resolveInvitation(formData, discardInvitation, "discard_invitation", "No se pudo descartar la invitación.");
}

export async function setRoleViewsAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const request = { request: "set_role_views", entity: "role", field: "role", valid: rolePermissionsSchema.shape.role, fallback: "No se pudieron actualizar los permisos." } as const;
  return administer(formData, request, async (actorId) => {
    const input = rolePermissionsSchema.safeParse({
      role: formData.get("role"),
      views: formData.getAll("views"),
      expected: formData.getAll("expected"),
    });
    if (!input.success) return { status: "error", message: "Datos inválidos." };
    const result = await setRoleViews({ actorId, ...input.data });
    refresh();
    return result;
  });
}

export async function createAreaAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const request = { request: "create_area", entity: "role", field: "name", valid: createAreaSchema.shape.name, fallback: "No se pudo crear el área." } as const;
  return administer(formData, request, async (actorId) => {
    const input = createAreaSchema.safeParse({ name: formData.get("name"), pages: formData.getAll("pages") });
    if (!input.success) return { status: "error", message: input.error.issues[0].message };
    const result = await createArea({ actorId, ...input.data });
    refresh();
    return result;
  });
}

export async function updateAreaAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const request = { request: "update_area", entity: "role", field: "areaId", valid: areaSchema.shape.areaId, fallback: "No se pudo actualizar el área." } as const;
  return administer(formData, request, async (actorId) => {
    const input = updateAreaSchema.safeParse({
      areaId: formData.get("areaId"),
      name: formData.get("name"),
      pages: formData.getAll("pages"),
      expectedName: formData.get("expectedName"),
      expected: formData.getAll("expected"),
    });
    if (!input.success) return { status: "error", message: input.error.issues[0].message };
    const result = await updateArea({ actorId, ...input.data });
    refresh();
    return result;
  });
}

export async function deleteAreaAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const request = { request: "delete_area", entity: "role", field: "areaId", valid: areaSchema.shape.areaId, fallback: "No se pudo eliminar el área." } as const;
  return administer(formData, request, async (actorId) => {
    const input = areaSchema.safeParse({ areaId: formData.get("areaId") });
    if (!input.success) return { status: "error", message: "Datos inválidos." };
    const result = await deleteArea(actorId, input.data.areaId);
    refresh();
    return result;
  });
}

export async function changeRoleAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const request = { request: "change_role", entity: "user", field: "userId", valid: roleChangeSchema.shape.userId, fallback: "No se pudo cambiar el rol." } as const;
  return administer(formData, request, async (actorId) => {
    const input = roleChangeSchema.safeParse({ userId: formData.get("userId"), role: formData.get("role") });
    if (!input.success) return { status: "error", message: "Datos inválidos." };
    const blocked = selfChangeError(actorId, input.data.userId, { role: input.data.role });
    if (blocked) return { status: "error", message: blocked };

    const change = () => db().transaction(async (tx) => {
      // Same row lock as completing an invitation, so a user never ends up with two roles.
      await tx.select({ id: users.id }).from(users).where(eq(users.id, input.data.userId)).for("update");
      const role = await findAssignableRole(tx, input.data.role);
      if (!role) return false;
      await tx.delete(userRoles).where(eq(userRoles.userId, input.data.userId));
      await tx.insert(userRoles).values({ userId: input.data.userId, roleId: role.id });
      await tx.insert(auditLogs).values({
        userId: actorId,
        action: "admin.role_changed",
        entity: "user",
        entityId: input.data.userId,
        metadata: { role: role.name, roleId: role.id },
      });
      return true;
    });
    const changed = await change().catch((error: unknown) => {
      if (isMissingRole(error)) return false;
      throw error;
    });
    refresh();
    return changed ? { status: "ok", message: "Rol actualizado." } : ROLE_GONE;
  });
}

export async function setActiveAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const request = { request: "set_active", entity: "user", field: "userId", valid: activeChangeSchema.shape.userId, fallback: "No se pudo actualizar el usuario." } as const;
  return administer(formData, request, async (actorId) => {
    const input = activeChangeSchema.safeParse({ userId: formData.get("userId"), active: formData.get("active") });
    if (!input.success) return { status: "error", message: "Datos inválidos." };
    const blocked = selfChangeError(actorId, input.data.userId, { active: input.data.active });
    if (blocked) return { status: "error", message: blocked };

    const [target] = await db().select({ email: users.email }).from(users).where(eq(users.id, input.data.userId));
    if (!target) return { status: "error", message: "Usuario no encontrado." };

    const change = { actorId, userId: input.data.userId, email: target.email };
    const result = await (input.data.active ? reactivateUser(change) : deactivateUser(change));
    // Any outcome may have changed the stored state.
    refresh();
    return result;
  });
}
