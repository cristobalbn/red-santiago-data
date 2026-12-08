import * as oidc from "openid-client";
import { type NextRequest, NextResponse } from "next/server";

import { tryAudit } from "@/server/audit";
import { enrollmentCookie, MFA_PAGE, MFA_TTL_SECONDS, sessionSubject } from "@/server/auth/mfa";
import { oidcConfig, safeReturnTo } from "@/server/auth/oidc";
import { hasPermission, PERMISSIONS } from "@/server/auth/permissions";
import { createSession, getCurrentUser } from "@/server/auth/session";
import { decryptToken, OAUTH_COOKIE } from "@/server/auth/session-token";
import { upsertUserOnLogin } from "@/server/auth/users";
import { env } from "@/server/env";

const FAILED = "No se pudo completar el inicio de sesión.";

/** Clock difference tolerated between this server and Cognito. */
const CLOCK_SKEW_SECONDS = 5;

const LOGGABLE_CODES = [
  /^OAUTH_[A-Z_]+$/, // openid-client
  /^(access_denied|invalid_(client|grant|request|scope)|server_error|temporarily_unavailable|unauthorized_client)$/,
  /^[0-9A-Z]{5}$/, // PostgreSQL
];

/** Never the error itself: openid-client attaches the token response, with its tokens, to it. */
function loggableCodes(error: unknown) {
  const { code, error: oauthError, cause } = (error ?? {}) as { code?: unknown; error?: unknown; cause?: { code?: unknown } };
  const allowed = (value: unknown) =>
    typeof value === "string" && LOGGABLE_CODES.some((pattern) => pattern.test(value)) ? value : undefined;
  return { code: allowed(code) ?? allowed(cause?.code), error: allowed(oauthError) };
}

function finish(response: NextResponse) {
  response.cookies.delete({ name: OAUTH_COOKIE, path: "/api/auth" });
  return response;
}

/**
 * The sign-in that precedes enrolling TOTP: it opens no session. The token is
 * kept only if the administrator already signed in proved who they are.
 */
async function continueEnrollment(userId: string, sub: string, accessToken: string) {
  const user = await getCurrentUser();
  if (!user || user.id !== userId || !hasPermission(user.permissions, PERMISSIONS.manageUsers)) {
    return finish(new NextResponse(FAILED, { status: 403 }));
  }
  if (await sessionSubject() !== sub) {
    await tryAudit({
      userId, action: "auth.mfa_totp_failed", entity: "user", entityId: userId,
      metadata: { result: "error", reason: "Se inició sesión con otra cuenta." },
    });
    return finish(new NextResponse("Inicia sesión con la misma cuenta que está abierta en la aplicación.", { status: 403 }));
  }
  const response = NextResponse.redirect(new URL(MFA_PAGE, env().APP_URL));
  response.cookies.set(await enrollmentCookie(user, accessToken));
  return finish(response);
}

/** Completes the code flow: validates state/PKCE and the ID token, then opens a session. */
export async function GET(request: NextRequest) {
  const pending = await decryptToken(request.cookies.get(OAUTH_COOKIE)?.value, env().AUTH_SESSION_SECRET, "oauth");
  if (!pending) return NextResponse.redirect(new URL("/api/auth/login", env().APP_URL));

  try {
    // Rebuild the URL from APP_URL so the check works behind CloudFront too.
    const current = new URL(request.nextUrl.pathname + request.nextUrl.search, env().APP_URL);
    const tokens = await oidc.authorizationCodeGrant(await oidcConfig(), current, {
      pkceCodeVerifier: pending.verifier,
      expectedState: pending.state,
      idTokenExpected: true,
      // `prompt=login` travels through the browser; `auth_time` proves it was honoured.
      ...(pending.mfaUserId ? { maxAge: MFA_TTL_SECONDS } : {}),
    });
    const claims = tokens.claims();
    if (!claims?.sub || typeof claims.email !== "string") throw new Error("ID token without sub/email");

    if (pending.mfaUserId) {
      // Recent is not enough: the password must have been typed for this enrollment.
      const typed = claims.auth_time;
      if (typed === undefined || pending.startedAt === undefined || typed < pending.startedAt - CLOCK_SKEW_SECONDS) {
        return finish(new NextResponse(FAILED, { status: 403 }));
      }
      return await continueEnrollment(pending.mfaUserId, claims.sub, tokens.access_token);
    }

    const name = typeof claims.name === "string" ? claims.name : null;
    const login = await upsertUserOnLogin({ sub: claims.sub, email: claims.email, name });
    if (login) {
      await createSession({ userId: login.userId, sub: claims.sub, email: claims.email, name, sv: login.sessionVersion });
    }

    return finish(login
      ? NextResponse.redirect(new URL(safeReturnTo(pending.returnTo), env().APP_URL))
      : new NextResponse(FAILED, { status: 403 }));
  } catch (error) {
    console.error("OIDC callback failed", loggableCodes(error));
    return new NextResponse(FAILED, { status: 400 });
  }
}
