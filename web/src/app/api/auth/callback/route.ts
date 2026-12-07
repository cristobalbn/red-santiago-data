import * as oidc from "openid-client";
import { type NextRequest, NextResponse } from "next/server";

import { oidcConfig, safeReturnTo } from "@/server/auth/oidc";
import { createSession } from "@/server/auth/session";
import { decryptToken, OAUTH_COOKIE } from "@/server/auth/session-token";
import { upsertUserOnLogin } from "@/server/auth/users";
import { env } from "@/server/env";

type OAuthState = { verifier: string; state: string; returnTo: string };

/** Completes the code flow: validates state/PKCE and the ID token, then opens a session. */
export async function GET(request: NextRequest) {
  const pending = await decryptToken<OAuthState>(request.cookies.get(OAUTH_COOKIE)?.value, env().AUTH_SESSION_SECRET);
  if (!pending) return NextResponse.redirect(new URL("/api/auth/login", env().APP_URL));

  try {
    // Rebuild the URL from APP_URL so the check works behind CloudFront too.
    const current = new URL(request.nextUrl.pathname + request.nextUrl.search, env().APP_URL);
    const tokens = await oidc.authorizationCodeGrant(await oidcConfig(), current, {
      pkceCodeVerifier: pending.verifier,
      expectedState: pending.state,
      idTokenExpected: true,
    });
    const claims = tokens.claims();
    if (!claims?.sub || typeof claims.email !== "string") throw new Error("ID token without sub/email");

    const name = typeof claims.name === "string" ? claims.name : null;
    const login = await upsertUserOnLogin({ sub: claims.sub, email: claims.email, name });
    if (login) {
      await createSession({ userId: login.userId, sub: claims.sub, email: claims.email, name, sv: login.sessionVersion });
    }

    const response = login
      ? NextResponse.redirect(new URL(safeReturnTo(pending.returnTo), env().APP_URL))
      : new NextResponse("No se pudo completar el inicio de sesión.", { status: 403 });
    response.cookies.delete({ name: OAUTH_COOKIE, path: "/api/auth" });
    return response;
  } catch (error) {
    console.error("OIDC callback failed", error);
    return new NextResponse("No se pudo completar el inicio de sesión.", { status: 400 });
  }
}
