import "server-only";

import { and, asc, desc, eq, inArray } from "drizzle-orm";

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
  /** Inactive here, but the audit trail does not confirm Cognito disabled the account. */
  cognitoPending: boolean;
};

const COGNITO_STEPS = [
  "admin.user_disabled",
  "admin.cognito_disabled",
  "admin.cognito_disable_failed",
  "admin.user_enable_requested",
  "admin.cognito_enable_failed",
  "admin.user_enabled",
];

/** Users whose latest activation step leaves Cognito unconfirmed. */
async function unconfirmedInCognito(): Promise<Set<string | null>> {
  const latest = await db()
    .selectDistinctOn([auditLogs.entityId], {
      userId: auditLogs.entityId,
      action: auditLogs.action,
      metadata: auditLogs.metadata,
    })
    .from(auditLogs)
    .where(and(eq(auditLogs.entity, "user"), inArray(auditLogs.action, COGNITO_STEPS)))
    .orderBy(auditLogs.entityId, desc(auditLogs.id));
  const unconfirmed = latest.filter(({ action, metadata }) =>
    // Deactivations recorded before this tracking carry no metadata: not flagged.
    action === "admin.user_disabled"
      ? (metadata as { cognito?: string }).cognito === "pending"
      : action !== "admin.cognito_disabled" && action !== "admin.user_enabled",
  );
  return new Set(unconfirmed.map(({ userId }) => userId));
}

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
  const unconfirmed = await unconfirmedInCognito();
  return {
    actorId: actor.id,
    users: rows.map((row) => ({ ...row, cognitoPending: !row.isActive && unconfirmed.has(row.id) })),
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
