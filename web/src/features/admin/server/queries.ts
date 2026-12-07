import "server-only";

import { and, asc, desc, eq, inArray } from "drizzle-orm";

import { PERMISSIONS } from "@/server/auth/permissions";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db/client";
import { auditLogs, roles, userRoles, users } from "@/server/db/schema";

import { ACTIVATION_ACTIONS, isCognitoConfirmed } from "../activation-history";

export type AdminUserRow = {
  id: string;
  email: string;
  displayName: string | null;
  isActive: boolean;
  lastLoginAt: Date | null;
  role: string | null;
  /** The audit trail does not prove that Cognito matches the local state. */
  cognitoUnknown: boolean;
};

export async function listUsers(): Promise<{ actorId: string; users: AdminUserRow[] }> {
  const actor = await requirePermission(PERMISSIONS.manageUsers);
  // One snapshot, so the local state and the trail it is checked against agree.
  const { rows, steps } = await db().transaction(async (tx) => ({
    rows: await tx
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
      .orderBy(asc(users.email)),
    steps: await tx
      .select({ id: auditLogs.id, userId: auditLogs.entityId, action: auditLogs.action, metadata: auditLogs.metadata })
      .from(auditLogs)
      .where(and(eq(auditLogs.entity, "user"), inArray(auditLogs.action, ACTIVATION_ACTIONS))),
  }), { isolationLevel: "repeatable read" });
  const trails = Map.groupBy(steps, (step) => step.userId);
  return {
    actorId: actor.id,
    users: rows.map((row) => ({ ...row, cognitoUnknown: !isCognitoConfirmed(trails.get(row.id) ?? [], row.isActive) })),
  };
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
