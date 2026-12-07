import "server-only";

import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";

import { env } from "@/server/env";

import { hasPermission, type Permission, type ViewPermission } from "./permissions";
import { decryptToken, encryptToken, SESSION_COOKIE, SESSION_TTL_SECONDS, type SessionData } from "./session-token";
import { type CurrentUser, loadUser } from "./users";

export async function createSession(data: SessionData): Promise<void> {
  const token = await encryptToken(data, env().AUTH_SESSION_SECRET, SESSION_TTL_SECONDS);
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: env().APP_URL.startsWith("https://"),
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

export async function destroySession(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}

/** An active user with an assigned role and fresh permissions (once per request). */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const session = await decryptToken<SessionData>(token, env().AUTH_SESSION_SECRET);
  if (!session) return null;
  const user = await loadUser(session.userId);
  return user?.isActive && user.roles.length > 0 ? user : null;
});

/** For pages: redirects to login when there is no valid session. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/login");
  return user;
}

/** Guards page reads, including nested routes and independently streamed components. */
export async function requireView(permission: ViewPermission | readonly ViewPermission[]): Promise<CurrentUser> {
  const user = await requireUser();
  const allowed = typeof permission === "string" ? [permission] : permission;
  if (!allowed.some((candidate) => hasPermission(user.permissions, candidate))) notFound();
  return user;
}

export class ForbiddenError extends Error {
  constructor(permission: Permission) {
    super(`Missing permission: ${permission}`);
  }
}

/** For Server Actions and Route Handlers: throws unless the user holds the permission. */
export async function requirePermission(permission: Permission): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user || !hasPermission(user.permissions, permission)) throw new ForbiddenError(permission);
  return user;
}
