import "server-only";

import { env } from "@/server/env";

import { decryptToken } from "./session-token";
import { type CurrentUser, loadUser } from "./users";

/**
 * An active user with a role, fresh permissions and a session not revoked since.
 * Shared by the proxy and the server checks, so both agree on who is signed in.
 */
export async function userFromToken(token: string | undefined): Promise<CurrentUser | null> {
  const session = await decryptToken(token, env().AUTH_SESSION_SECRET);
  if (!session) return null;
  const user = await loadUser(session.userId);
  return user?.isActive && user.roles.length > 0 && user.sessionVersion === session.sv ? user : null;
}
