import "server-only";

import { asc, desc, eq } from "drizzle-orm";

import { PERMISSIONS } from "@/server/auth/permissions";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db/client";
import { auditLogs, roles, userRoles, users } from "@/server/db/schema";

export type AdminUserRow = {
  id: string;
  email: string;
  displayName: string | null;
  isActive: boolean;
  lastLoginAt: Date | null;
  role: string | null;
};

export async function listUsers(): Promise<{ actorId: string; users: AdminUserRow[] }> {
  const actor = await requirePermission(PERMISSIONS.manageUsers);
  const rows = await db()
    .select({
      id: users.id,
      email: users.email,
      displayName: users.displayName,
      isActive: users.isActive,
      lastLoginAt: users.lastLoginAt,
      role: roles.name,
    })
    .from(users)
    .leftJoin(userRoles, eq(userRoles.userId, users.id))
    .leftJoin(roles, eq(roles.id, userRoles.roleId))
    .orderBy(asc(users.email));
  return { actorId: actor.id, users: rows };
}

export type AuditRow = {
  id: number;
  occurredAt: Date;
  actor: string | null;
  action: string;
  entity: string;
  entityId: string | null;
};

export async function listAuditLog(limit = 100): Promise<AuditRow[]> {
  await requirePermission(PERMISSIONS.viewAudit);
  return db()
    .select({
      id: auditLogs.id,
      occurredAt: auditLogs.occurredAt,
      actor: users.email,
      action: auditLogs.action,
      entity: auditLogs.entity,
      entityId: auditLogs.entityId,
    })
    .from(auditLogs)
    .leftJoin(users, eq(users.id, auditLogs.userId))
    .orderBy(desc(auditLogs.occurredAt))
    .limit(limit);
}
