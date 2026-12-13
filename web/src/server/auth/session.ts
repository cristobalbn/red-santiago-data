import "server-only";

import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";

import { env } from "@/server/env";

import { userFromToken } from "./current-user";
import { sessionCookieOptions } from "./session-cookie";
import { hasPermission, type Permission } from "./permissions";
import { decryptToken, encryptToken, SESSION_COOKIE, SESSION_IDLE_SECONDS, type SessionData } from "./session-token";
import { type CurrentUser, revokeSessions } from "./users";

export async function createSession(data: SessionData): Promise<void> {
  const token = await encryptToken(data, env().AUTH_SESSION_SECRET, SESSION_IDLE_SECONDS);
  (await cookies()).set(SESSION_COOKIE, token, sessionCookieOptions(SESSION_IDLE_SECONDS));
}

async function readSession(): Promise<SessionData | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return decryptToken(token, env().AUTH_SESSION_SECRET);
}

/**
 * Who the session cookie belongs to, even if it no longer holds: only to name the
 * actor of a refused request, never to authorize one.
 */
export async function sessionUserId(): Promise<string | null> {
  try {
    return (await readSession())?.userId ?? null;
  } catch {
    return null;
  }
}

/** Revokes on the server first: if that fails the cookie stays, so signing out can be retried. */
export async function destroySession(): Promise<void> {
  const session = await readSession();
  if (session) await revokeSessions(session.userId, session.sv);
  // A `__Host-` cookie is only cleared by a response that is also Secure.
  (await cookies()).delete({ name: SESSION_COOKIE, ...sessionCookieOptions(0) });
}

/** The signed-in user, if the session still holds (once per request). */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> =>
  userFromToken((await cookies()).get(SESSION_COOKIE)?.value));

/** Whether to show something, such as a link to a page, to the current user. */
export async function can(permission: Permission): Promise<boolean> {
  const user = await getCurrentUser();
  return user !== null && hasPermission(user.permissions, permission);
}

/** For pages: redirects to login when there is no valid session. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/login");
  return user;
}

/**
 * Guards page reads, including nested routes and independently streamed components.
 * The proxy already answers 404 before streaming; this is the second check.
 */
export async function requireView(permission: Permission | readonly Permission[]): Promise<CurrentUser> {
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
