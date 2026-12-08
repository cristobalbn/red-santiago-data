/**
 * TOTP enrollment for administrators (decision 031). Managed login does not
 * offer it while MFA is optional, so the app signs the administrator in again
 * for a token that may call the user's own Cognito operations. That token lives
 * only in a short encrypted cookie; the TOTP secret is never stored.
 */
import "server-only";

import { cookies } from "next/headers";
import * as oidc from "openid-client";

import { env } from "@/server/env";

import { userFromToken } from "./current-user";
import { callbackUrl, oidcConfig } from "./oidc";
import { hasPermission, PERMISSIONS } from "./permissions";
import { decryptToken, encryptToken, OAUTH_COOKIE, SESSION_COOKIE, type TokenData } from "./session-token";
import type { CurrentUser } from "./users";

export const MFA_PAGE = "/admin/security";
export const MFA_COOKIE = "rsd_mfa";
/** How long the administrator has to enroll, and how recent the sign-in must be. */
export const MFA_TTL_SECONDS = 5 * 60;
/** `aws.cognito.signin.user.admin` is requested here only, never at normal sign-in. */
const MFA_SCOPE = "openid email aws.cognito.signin.user.admin";

const cookieOptions = (path: string, maxAge: number) => ({
  httpOnly: true,
  secure: env().APP_URL.startsWith("https://"),
  sameSite: "lax" as const,
  path,
  maxAge,
});

/** The Cognito URL that asks for the password again; the callback recognizes the flow by its cookie. */
export async function startMfaSignIn(user: CurrentUser): Promise<string> {
  const verifier = oidc.randomPKCECodeVerifier();
  const state = oidc.randomState();
  const url = oidc.buildAuthorizationUrl(await oidcConfig(), {
    redirect_uri: callbackUrl(),
    scope: MFA_SCOPE,
    code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
    code_challenge_method: "S256",
    state,
    prompt: "login",
    login_hint: user.email,
    lang: "es",
  });
  const pending = { verifier, state, returnTo: MFA_PAGE, mfaUserId: user.id, startedAt: Math.floor(Date.now() / 1000) };
  (await cookies()).set(
    OAUTH_COOKIE,
    await encryptToken(pending, env().AUTH_SESSION_SECRET, MFA_TTL_SECONDS, "oauth"),
    cookieOptions("/api/auth", MFA_TTL_SECONDS),
  );
  return url.toString();
}

/** The Cognito `sub` of the current session cookie. */
export async function sessionSubject(): Promise<string | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return (await decryptToken(token, env().AUTH_SESSION_SECRET))?.sub ?? null;
}

export async function enrollmentCookie(user: CurrentUser, accessToken: string) {
  const enrollment: TokenData<"mfa"> = { accessToken, userId: user.id, sv: user.sessionVersion };
  return {
    name: MFA_COOKIE,
    value: await encryptToken(enrollment, env().AUTH_SESSION_SECRET, MFA_TTL_SECONDS, "mfa"),
    ...cookieOptions(MFA_PAGE, MFA_TTL_SECONDS),
  };
}

/** The token of an enrollment started by this user in this same session, if it has not expired. */
export async function enrollmentToken(user: CurrentUser): Promise<string | null> {
  const token = (await cookies()).get(MFA_COOKIE)?.value;
  const enrollment = await decryptToken(token, env().AUTH_SESSION_SECRET, "mfa");
  return enrollment?.userId === user.id && enrollment.sv === user.sessionVersion ? enrollment.accessToken : null;
}

/**
 * Whether the same session still administers, read again from the database:
 * `getCurrentUser` is cached for the request, and Cognito calls take time.
 */
export async function stillAdministers(user: CurrentUser): Promise<boolean> {
  const current = await userFromToken((await cookies()).get(SESSION_COOKIE)?.value);
  return current?.id === user.id
    && current.sessionVersion === user.sessionVersion
    && hasPermission(current.permissions, PERMISSIONS.manageUsers);
}

export async function endEnrollment(): Promise<void> {
  (await cookies()).set(MFA_COOKIE, "", cookieOptions(MFA_PAGE, 0));
}
