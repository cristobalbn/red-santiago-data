import "server-only";

import { and, eq, exists, sql } from "drizzle-orm";

import { db } from "@/server/db/client";
import { auditLogs, roles, userRoles, users } from "@/server/db/schema";
import { env } from "@/server/env";

import { DEFAULT_ROLES } from "./permissions";

type Claims = { sub: string; email: string; name: string | null };

/**
 * Records a login for an active user with an assigned role. Bootstrap can grant
 * the first role only when this login creates the configured administrator.
 */
export async function upsertUserOnLogin(claims: Claims): Promise<{ userId: string; sessionVersion: number } | null> {
  const bootstrap = env().BOOTSTRAP_ADMIN_EMAIL;
  const matchesBootstrap = bootstrap?.toLowerCase() === claims.email.toLowerCase();
  const profile = { email: claims.email, displayName: claims.name };

  return db().transaction(async (tx) => {
    // The unique subject makes exactly one concurrent login eligible for bootstrap.
    const [created] = await tx
      .insert(users)
      .values({ cognitoSub: claims.sub, ...profile })
      .onConflictDoNothing({ target: users.cognitoSub })
      .returning({ id: users.id });

    // Keep newly registered identities visible to administrators while they await a role.
    if (created && !matchesBootstrap) return null;

    const assignedRole = tx.select({ roleId: userRoles.roleId })
      .from(userRoles)
      .where(eq(userRoles.userId, users.id));
    const [user] = await tx
      .update(users)
      .set({ ...profile, lastLoginAt: new Date() })
      .where(and(
        eq(users.cognitoSub, claims.sub),
        eq(users.isActive, true),
        created ? undefined : exists(assignedRole),
      ))
      // Read with the active check: a deactivation committed later outdates this session.
      .returning({ id: users.id, sessionVersion: users.sessionVersion });
    if (!user) return null;

    await tx.insert(roles).values(DEFAULT_ROLES).onConflictDoNothing({ target: roles.name });
    if (created) {
      const [admin] = await tx.select({ id: roles.id }).from(roles).where(eq(roles.name, "admin"));
      await tx.insert(userRoles).values({ userId: user.id, roleId: admin.id });
    }

    await tx.insert(auditLogs).values({ userId: user.id, action: "auth.login", entity: "user", entityId: user.id });
    return { userId: user.id, sessionVersion: user.sessionVersion };
  });
}

/**
 * Signs the user out everywhere: every cookie issued so far stops working. Only a
 * current session may do it, so an old cookie cannot end newer ones.
 */
export async function revokeSessions(userId: string, version: number): Promise<void> {
  await db().transaction(async (tx) => {
    const revoked = await tx
      .update(users)
      .set({ sessionVersion: sql`${users.sessionVersion} + 1` })
      .where(and(eq(users.id, userId), eq(users.sessionVersion, version)))
      .returning({ id: users.id });
    if (revoked.length) {
      await tx.insert(auditLogs).values({ userId, action: "auth.logout", entity: "user", entityId: userId });
    }
  });
}

export type CurrentUser = {
  id: string;
  email: string;
  displayName: string | null;
  isActive: boolean;
  sessionVersion: number;
  roles: string[];
  permissions: string[];
};

export async function loadUser(userId: string): Promise<CurrentUser | null> {
  const granted = await db()
    .select({
      user: {
        id: users.id,
        email: users.email,
        displayName: users.displayName,
        isActive: users.isActive,
        sessionVersion: users.sessionVersion,
      },
      role: { name: roles.name, permissions: roles.permissions },
    })
    .from(users)
    .leftJoin(userRoles, eq(userRoles.userId, users.id))
    .leftJoin(roles, eq(roles.id, userRoles.roleId))
    .where(eq(users.id, userId));
  const user = granted[0]?.user;
  if (!user) return null;
  const assigned = granted.flatMap(({ role }) => role ? [role] : []);
  return {
    ...user,
    roles: assigned.map((role) => role.name).sort(),
    permissions: [...new Set(assigned.flatMap((role) => role.permissions))].sort(),
  };
}
