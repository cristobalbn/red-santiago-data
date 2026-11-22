import "server-only";

import { eq } from "drizzle-orm";

import { db } from "@/server/db/client";
import { auditLogs, roles, userRoles, users } from "@/server/db/schema";
import { env } from "@/server/env";

import { DEFAULT_ROLES } from "./permissions";

/** Creates the default roles if missing (idempotent). */
export async function ensureDefaultRoles(): Promise<void> {
  await db()
    .insert(roles)
    .values(DEFAULT_ROLES)
    .onConflictDoNothing({ target: roles.name });
}

type Claims = { sub: string; email: string; name: string | null };

/**
 * Mirrors the Cognito identity into `users` on every login and assigns the
 * admin role to BOOTSTRAP_ADMIN_EMAIL the first time it signs in.
 */
export async function upsertUserOnLogin(claims: Claims): Promise<string> {
  await ensureDefaultRoles();
  const [user] = await db()
    .insert(users)
    .values({ cognitoSub: claims.sub, email: claims.email, displayName: claims.name, lastLoginAt: new Date() })
    .onConflictDoUpdate({
      target: users.cognitoSub,
      set: { email: claims.email, displayName: claims.name, lastLoginAt: new Date() },
    })
    .returning({ id: users.id, isActive: users.isActive });

  const bootstrap = env().BOOTSTRAP_ADMIN_EMAIL;
  if (bootstrap && bootstrap.toLowerCase() === claims.email.toLowerCase()) {
    const [admin] = await db().select({ id: roles.id }).from(roles).where(eq(roles.name, "admin"));
    await db().insert(userRoles).values({ userId: user.id, roleId: admin.id }).onConflictDoNothing();
  }

  await db().insert(auditLogs).values({ userId: user.id, action: "auth.login", entity: "user", entityId: user.id });
  return user.id;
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
