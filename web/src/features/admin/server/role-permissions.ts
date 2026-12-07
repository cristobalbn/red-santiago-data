import "server-only";

import { eq } from "drizzle-orm";

import { type EditableRole, VIEW_PERMISSIONS, type ViewPermission } from "@/server/auth/permissions";
import { db } from "@/server/db/client";
import { auditLogs, roles } from "@/server/db/schema";

export type RolePermissionsResult = { status: "ok" | "error"; message: string };

const isView = (code: string) => (Object.values(VIEW_PERMISSIONS) as string[]).includes(code);

/**
 * Replaces the view permissions of a role. Every other permission it holds is
 * kept as it is, so this can neither grant nor remove an action. Requests read
 * permissions from the database, so the change applies from the next one.
 */
export async function setRoleViews(change: {
  actorId: string;
  role: EditableRole;
  views: ViewPermission[];
  expected: ViewPermission[];
}): Promise<RolePermissionsResult> {
  return db().transaction(async (tx) => {
    const [role] = await tx
      .select({ id: roles.id, permissions: roles.permissions })
      .from(roles)
      .where(eq(roles.name, change.role))
      .for("update");
    if (!role) return { status: "error", message: "El rol no existe." };

    const current = role.permissions.filter(isView).sort();
    if (current.join() !== change.expected.join()) {
      return { status: "error", message: "El rol cambió mientras lo editabas. Revisa los permisos vigentes." };
    }
    const added = change.views.filter((view) => !current.includes(view));
    const removed = current.filter((view) => !(change.views as string[]).includes(view));
    if (!added.length && !removed.length) return { status: "ok", message: "Sin cambios." };

    await tx
      .update(roles)
      .set({ permissions: [...role.permissions.filter((code) => !isView(code)), ...change.views] })
      .where(eq(roles.id, role.id));
    await tx.insert(auditLogs).values({
      userId: change.actorId,
      action: "admin.role_permissions_changed",
      entity: "role",
      entityId: role.id,
      metadata: { role: change.role, added, removed },
    });
    return { status: "ok", message: "Permisos actualizados." };
  });
}
