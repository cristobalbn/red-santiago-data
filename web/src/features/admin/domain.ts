import { z } from "zod";

import { DEFAULT_ROLES, EDITABLE_ROLES, VIEW_PERMISSIONS } from "@/server/auth/permissions";

export const ROLE_NAMES = DEFAULT_ROLES.map((role) => role.name) as [string, ...string[]];

export const inviteSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email("Correo inválido")),
  role: z.enum(ROLE_NAMES),
});

export const roleChangeSchema = z.object({
  userId: z.uuid(),
  role: z.enum(ROLE_NAMES),
});

export const activeChangeSchema = z.object({
  userId: z.uuid(),
  active: z.enum(["true", "false"]).transform((value) => value === "true"),
});

const viewList = z.array(z.enum(VIEW_PERMISSIONS)).transform((views) => [...new Set(views)].sort());

export const rolePermissionsSchema = z.object({
  role: z.enum(EDITABLE_ROLES),
  views: viewList,
  /** What the editor saw, to refuse overwriting someone else's change. */
  expected: viewList,
});

export const invitationSchema = z.object({ invitationId: z.uuid() });

/**
 * Guards against locking the platform: an admin cannot remove their own admin
 * role or deactivate themselves (someone else must do it).
 */
export function selfChangeError(
  actorId: string,
  targetId: string,
  change: { role?: string; active?: boolean },
): string | null {
  if (actorId !== targetId) return null;
  if (change.role !== undefined && change.role !== "admin") return "No puedes quitarte tu propio rol de administrador.";
  if (change.active === false) return "No puedes desactivar tu propia cuenta.";
  return null;
}
