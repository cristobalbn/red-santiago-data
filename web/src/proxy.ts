import { type NextRequest, NextResponse } from "next/server";

import { decryptToken, SESSION_COOKIE } from "@/server/auth/session-token";

const PUBLIC_PREFIXES = ["/api/auth/", "/api/health"];

/**
 * 1. In AWS only CloudFront may reach the Lambda Function URL: CloudFront adds a
 *    secret header that direct callers of the (public) Function URL cannot know.
 * 2. Optimistic gate: redirects to login when there is no valid session cookie.
 *    It is NOT the security boundary — every page, action and route handler
 *    re-checks the session and permissions on the server.
 */
export async function proxy(request: NextRequest) {
  const originSecret = process.env.ORIGIN_VERIFY_SECRET;
  const { pathname, search } = request.nextUrl;
  const isHealth = pathname === "/api/health"; // Lambda Web Adapter readiness probe (local call)
  if (originSecret && !isHealth && request.headers.get("x-origin-verify") !== originSecret) {
    return new NextResponse("Forbidden", { status: 403 });
  }
  if (PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return NextResponse.next();

  const secret = process.env.AUTH_SESSION_SECRET ?? "";
  const session = await decryptToken(request.cookies.get(SESSION_COOKIE)?.value, secret);
  if (session) return NextResponse.next();

  // Behind CloudFront the request host is the Function URL; redirect to the public URL.
  const login = new URL("/api/auth/login", process.env.APP_URL ?? request.url);
  login.searchParams.set("returnTo", pathname + search);
  return NextResponse.redirect(login);
}

export const config = {
  // Everything except static assets (served by CloudFront from its cache).
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|ico)$).*)"],
};
