/**
 * Encrypted session tokens (JWE, dir + A256GCM). No `server-only` import so the
 * proxy can use it too; the secret is always passed in explicitly.
 */
import { EncryptJWT, jwtDecrypt } from "jose";
import { z } from "zod";

export const SESSION_COOKIE = "rsd_session";
/** Short-lived cookie holding PKCE verifier, state and return path during login. */
export const OAUTH_COOKIE = "rsd_oauth";
export const SESSION_TTL_SECONDS = 8 * 60 * 60;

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
