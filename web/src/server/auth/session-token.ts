/**
 * Encrypted session tokens (JWE, dir + A256GCM). No `server-only` import so the
 * proxy can use it too; the secret is always passed in explicitly.
 */
import { EncryptJWT, jwtDecrypt } from "jose";
import { z } from "zod";

/** Over HTTPS the `__Host-` prefix makes the browser refuse a cookie set for another host or path. */
export const SESSION_COOKIE = process.env.APP_URL?.startsWith("https://") ? "__Host-rsd_session" : "rsd_session";
/** Short-lived cookie holding PKCE verifier, state and return path during login. */
export const OAUTH_COOKIE = "rsd_oauth";
/** A sign-in never lasts longer than this, however much it is used (decision 036). */
export const SESSION_TTL_SECONDS = 8 * 60 * 60;
/** Without requests for this long, the session ends. */
export const SESSION_IDLE_SECONDS = 30 * 60;
/** The cookie is re-issued at most this often, so idle time is between 25 and 30 minutes. */
const SESSION_REFRESH_SECONDS = 5 * 60;

/**
 * What each cookie holds. All are encrypted with the same key, so the purpose
 * travels in the authenticated header: one is never accepted as another.
 */
const SCHEMAS = {
  session: z.object({
    userId: z.string(),
    sub: z.string(),
    email: z.string(),
    name: z.string().nullable(),
    /** `users.session_version` at sign-in. */
    sv: z.int(),
    /** When the password was typed, kept across re-issues. Absent in a first cookie: its `iat`. */
    loginAt: z.int().optional(),
  }),
  oauth: z.object({
    verifier: z.string(),
    state: z.string(),
    returnTo: z.string(),
    /** Only for the sign-in that precedes enrolling TOTP: who asked and when. */
    mfaUserId: z.string().optional(),
    startedAt: z.int().optional(),
  }),
  mfa: z.object({ accessToken: z.string(), userId: z.string(), sv: z.int() }),
};

export type TokenPurpose = keyof typeof SCHEMAS;
export type TokenData<P extends TokenPurpose> = z.infer<(typeof SCHEMAS)[P]>;
export type SessionData = TokenData<"session">;

const typeOf = (purpose: TokenPurpose) => `rsd-${purpose}+jwt`;

async function keyFrom(secret: string): Promise<Uint8Array> {
  if (secret.length < 32) throw new Error("AUTH_SESSION_SECRET must be at least 32 characters");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return new Uint8Array(digest);
}

export async function encryptToken(
  payload: Record<string, unknown>,
  secret: string,
  ttlSeconds: number,
  purpose: TokenPurpose = "session",
): Promise<string> {
  return new EncryptJWT(payload)
    .setProtectedHeader({ alg: "dir", enc: "A256GCM", typ: typeOf(purpose) })
    .setIssuedAt()
    .setExpirationTime(`${ttlSeconds}s`)
    .encrypt(await keyFrom(secret));
}

/**
 * A session cookie with a new idle window, or null when it is still fresh or has
 * reached its absolute limit. Callers check revocation and permissions themselves.
 */
export async function refreshSessionToken(
  token: string,
  secret: string,
): Promise<{ token: string; maxAge: number } | null> {
  try {
    const { payload } = await jwtDecrypt(token, await keyFrom(secret), { typ: typeOf("session") });
    const session = SCHEMAS.session.safeParse(payload);
    if (!session.success || payload.iat === undefined) return null;
    const now = Math.floor(Date.now() / 1000);
    if (now - payload.iat < SESSION_REFRESH_SECONDS) return null;
    const loginAt = session.data.loginAt ?? payload.iat;
    const maxAge = Math.min(SESSION_IDLE_SECONDS, loginAt + SESSION_TTL_SECONDS - now);
    if (maxAge <= 0) return null;
    return { token: await encryptToken({ ...session.data, loginAt }, secret, maxAge), maxAge };
  } catch {
    return null;
  }
}

/** The payload, or null when the token is missing, tampered with, expired or not of this purpose. */
export async function decryptToken<P extends TokenPurpose = "session">(
  token: string | undefined,
  secret: string,
  purpose?: P,
): Promise<TokenData<P> | null> {
  if (!token) return null;
  const expected: TokenPurpose = purpose ?? "session";
  try {
    const { payload } = await jwtDecrypt(token, await keyFrom(secret), { typ: typeOf(expected) });
    const parsed = SCHEMAS[expected].safeParse(payload);
    return parsed.success ? parsed.data as TokenData<P> : null;
  } catch {
    return null;
  }
}
