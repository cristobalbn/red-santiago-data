import * as oidc from "openid-client";
import { connection, type NextRequest, NextResponse } from "next/server";

import { callbackUrl, oidcConfig, safeReturnTo } from "@/server/auth/oidc";
import { encryptToken, OAUTH_COOKIE } from "@/server/auth/session-token";
import { env } from "@/server/env";

const OAUTH_TTL_SECONDS = 10 * 60;

/** Starts the authorization code flow with PKCE against Cognito managed login. */
export async function GET(request: NextRequest) {
  await connection(); // per-request: never prerender at build time
  const config = await oidcConfig();
  const verifier = oidc.randomPKCECodeVerifier();
  const state = oidc.randomState();
  const returnTo = safeReturnTo(request.nextUrl.searchParams.get("returnTo"));

  const authorizationUrl = oidc.buildAuthorizationUrl(config, {
    redirect_uri: callbackUrl(),
    scope: "openid email profile",
    code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
    code_challenge_method: "S256",
    state,
    lang: "es",
  });

  const response = NextResponse.redirect(authorizationUrl);
  response.cookies.set(OAUTH_COOKIE, await encryptToken({ verifier, state, returnTo }, env().AUTH_SESSION_SECRET, OAUTH_TTL_SECONDS, "oauth"), {
    httpOnly: true,
    secure: env().APP_URL.startsWith("https://"),
    sameSite: "lax",
    path: "/api/auth",
    maxAge: OAUTH_TTL_SECONDS,
  });
  return response;
}
