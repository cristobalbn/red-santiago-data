import { type NextRequest, NextResponse } from "next/server";

import { decryptToken, SESSION_COOKIE } from "@/server/auth/session-token";

/**
 * Optimistic gate: redirects to login when there is no valid session cookie.
 * It is NOT the security boundary — every page, action and route handler
 * re-checks the session and permissions on the server.
 */
export async function proxy(request: NextRequest) {
  const secret = process.env.AUTH_SESSION_SECRET ?? "";
  const session = await decryptToken(request.cookies.get(SESSION_COOKIE)?.value, secret);
  if (session) return NextResponse.next();

  const login = new URL("/api/auth/login", request.url);
  login.searchParams.set("returnTo", request.nextUrl.pathname + request.nextUrl.search);
  return NextResponse.redirect(login);
}

export const config = {
  // Everything except auth endpoints and static assets.
  matcher: ["/((?!api/auth|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|ico)$).*)"],
};
