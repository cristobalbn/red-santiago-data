import "server-only";

import { and, asc, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";

import { EDITABLE_ROLES, PERMISSIONS } from "@/server/auth/permissions";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db/client";
import { auditLogs, invitations, roles, userRoles, users } from "@/server/db/schema";

import { ACTIVATION_ACTIONS, isCognitoConfirmed } from "../activation-history";

export type AdminUserRow = {
  id: string;
  email: string;
  displayName: string | null;
  isActive: boolean;
  lastLoginAt: Date | null;
  role: string | null;
  /** What a role selector holds for this user: the area id, or the role name. */
  roleValue: string | null;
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
        roleValue: sql<string | null>`case when ${roles.baseRole} is null then ${roles.name} else ${roles.id}::text end`,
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

export type InvitationRow = {
  id: string;
  email: string;
  role: string;
  invitedBy: string | null;
  createdAt: Date;
  problem: "no_confirmation" | "already_exists" | "local_failed" | null;
  /** Cognito answered this invitation with a `sub`. */
  confirmed: boolean;
  /** An account with this email is registered locally. */
  hasLocalAccount: boolean;
};

export async function listOpenInvitations(): Promise<InvitationRow[]> {
  await requirePermission(PERMISSIONS.manageUsers);
  return db()
    .select({
      id: invitations.id,
      email: invitations.email,
      role: roles.name,
      invitedBy: users.email,
      createdAt: invitations.createdAt,
      problem: invitations.problem,
      confirmed: sql<boolean>`${invitations.cognitoSub} is not null`,
      hasLocalAccount: sql<boolean>`exists (select 1 from users u where lower(u.email) = ${invitations.email})`,
    })
    .from(invitations)
    .innerJoin(roles, eq(roles.id, invitations.roleId))
    .leftJoin(users, eq(users.id, invitations.invitedBy))
    .where(eq(invitations.status, "open"))
    .orderBy(asc(invitations.createdAt));
}

export async function listEditableRoles(): Promise<{ name: string; permissions: string[] }[]> {
  await requirePermission(PERMISSIONS.manageUsers);
  return db()
    .select({ name: roles.name, permissions: roles.permissions })
    .from(roles)
    .where(inArray(roles.name, [...EDITABLE_ROLES]))
    .orderBy(asc(roles.name));
}

export type AreaRow = {
  id: string;
  name: string;
  permissions: string[];
  users: number;
  openInvitations: number;
};

export async function listAreas(): Promise<AreaRow[]> {
  await requirePermission(PERMISSIONS.manageUsers);
  return db()
    .select({
      id: roles.id,
      name: roles.name,
      permissions: roles.permissions,
      // Written out: inside a single-table select drizzle leaves "id" unqualified.
      users: sql<number>`(select count(*)::int from user_roles u where u.role_id = "roles"."id")`,
      openInvitations: sql<number>`(select count(*)::int from invitations i where i.role_id = "roles"."id" and i.status = 'open')`,
    })
    .from(roles)
    .where(isNotNull(roles.baseRole))
    .orderBy(asc(roles.name));
}

export type AuditRow = {
  id: number;
  occurredAt: Date;
  actor: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  /** Only for what did not complete: which request, how it ended and why. */
  request: string | null;
  result: "error" | "partial" | null;
  reason: string | null;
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
      request: sql<string | null>`${auditLogs.metadata}->>'request'`,
      result: sql<AuditRow["result"]>`${auditLogs.metadata}->>'result'`,
      reason: sql<string | null>`${auditLogs.metadata}->>'reason'`,
    })
    .from(auditLogs)
    .leftJoin(users, eq(users.id, auditLogs.userId))
    .orderBy(desc(auditLogs.occurredAt))
    .limit(limit);
}
