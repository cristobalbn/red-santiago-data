import "server-only";

import { and, eq, exists } from "drizzle-orm";

import { db } from "@/server/db/client";
import { auditLogs, roles, userRoles, users } from "@/server/db/schema";
import { env } from "@/server/env";

import { DEFAULT_ROLES } from "./permissions";

type Claims = { sub: string; email: string; name: string | null };

/**
 * Records a login for an active user with an assigned role. Bootstrap can grant
 * the first role only when this login creates the configured administrator.
 */
export async function upsertUserOnLogin(claims: Claims): Promise<string | null> {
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
      .returning({ id: users.id });
    if (!user) return null;

    await tx.insert(roles).values(DEFAULT_ROLES).onConflictDoNothing({ target: roles.name });
    if (created) {
      const [admin] = await tx.select({ id: roles.id }).from(roles).where(eq(roles.name, "admin"));
      await tx.insert(userRoles).values({ userId: user.id, roleId: admin.id });
    }

    await tx.insert(auditLogs).values({ userId: user.id, action: "auth.login", entity: "user", entityId: user.id });
    return user.id;
  });
}

export type CurrentUser = {
  id: string;
  email: string;
  displayName: string | null;
  isActive: boolean;
  roles: string[];
  permissions: string[];
};

export async function loadUser(userId: string): Promise<CurrentUser | null> {
  const [user] = await db()
    .select({ id: users.id, email: users.email, displayName: users.displayName, isActive: users.isActive })
    .from(users)
    .where(eq(users.id, userId));
  if (!user) return null;
  const granted = await db()
    .select({ name: roles.name, permissions: roles.permissions })
    .from(userRoles)
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .where(eq(userRoles.userId, userId));
  return {
    ...user,
    roles: granted.map((role) => role.name).sort(),
    permissions: [...new Set(granted.flatMap((role) => role.permissions))].sort(),
  };
}
