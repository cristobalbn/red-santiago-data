import "server-only";

import { and, eq } from "drizzle-orm";

import { db } from "@/server/db/client";
import { auditLogs, roles, userRoles, users } from "@/server/db/schema";
import { env } from "@/server/env";

import { DEFAULT_ROLES } from "./permissions";

type Claims = { sub: string; email: string; name: string | null };

/**
 * Records an active login and grants bootstrap admin only when the login creates the account.
 */
export async function upsertUserOnLogin(claims: Claims): Promise<string | null> {
  const bootstrap = env().BOOTSTRAP_ADMIN_EMAIL;
  const profile = { email: claims.email, displayName: claims.name, lastLoginAt: new Date() };

  return db().transaction(async (tx) => {
    // The unique subject makes exactly one concurrent login eligible for bootstrap.
    const [created] = await tx
      .insert(users)
      .values({ cognitoSub: claims.sub, ...profile })
      .onConflictDoNothing({ target: users.cognitoSub })
      .returning({ id: users.id });

    const user = created ?? (await tx
      .update(users)
      .set(profile)
      .where(and(eq(users.cognitoSub, claims.sub), eq(users.isActive, true)))
      .returning({ id: users.id }))[0];
    if (!user) return null;

    await tx.insert(roles).values(DEFAULT_ROLES).onConflictDoNothing({ target: roles.name });
    if (created && bootstrap && bootstrap.toLowerCase() === claims.email.toLowerCase()) {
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
