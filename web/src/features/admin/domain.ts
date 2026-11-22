import { z } from "zod";

import { DEFAULT_ROLES } from "@/server/auth/permissions";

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
