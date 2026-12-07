import { z } from "zod";

import { AREA_PAGES, DEFAULT_ROLES, EDITABLE_ROLES, VIEW_PERMISSIONS } from "@/server/auth/permissions";

export const ROLE_NAMES = DEFAULT_ROLES.map((role) => role.name) as [string, ...string[]];

/** A default role by name, or an area by id: an area keeps its id when renamed. */
const roleRef = z.union([z.enum(ROLE_NAMES), z.uuid()]);

export const inviteSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email("Correo inválido")),
  role: roleRef,
});

export const roleChangeSchema = z.object({
  userId: z.uuid(),
  role: roleRef,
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

/** Letters are limited to Spanish ones, so a lookalike alphabet cannot pass for another name. */
const AREA_NAME = /^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ][A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9 &.-]{1,39}$/;
const RESERVED_NAMES = ["admin", "administrador", "administradora", "administrator", "analyst", "analista", "viewer"];

/** Names with the same key look like the same name: case, accents and separators are ignored. */
export const areaNameKey = (name: string) => name.normalize("NFD").toLowerCase().replace(/[^a-z0-9]/g, "");

const areaName = z.string()
  .transform((name) => name.normalize("NFC").trim().replace(/ +/g, " "))
  .pipe(z.string()
    .regex(AREA_NAME, "El nombre debe tener de 2 a 40 caracteres, empezar con una letra y usar solo letras, números, espacios, &, punto o guion.")
    .refine((name) => areaNameKey(name).length > 1, "El nombre debe tener al menos dos letras o números.")
    .refine((name) => !RESERVED_NAMES.includes(areaNameKey(name)), "Ese nombre está reservado para los roles de la plataforma."));

const pageList = z.array(z.enum(AREA_PAGES)).transform((pages) => [...new Set(pages)].sort());

export const createAreaSchema = z.object({ name: areaName, pages: pageList });

export const updateAreaSchema = z.object({
  areaId: z.uuid(),
  name: areaName,
  pages: pageList,
  /** What the editor saw, to refuse overwriting someone else's change. */
  expectedName: z.string(),
  expected: z.array(z.string()).transform((pages) => pages.toSorted()),
});

export const areaSchema = z.object({ areaId: z.uuid() });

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
