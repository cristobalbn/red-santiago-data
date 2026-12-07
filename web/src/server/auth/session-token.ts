/**
 * Encrypted session tokens (JWE, dir + A256GCM). No `server-only` import so the
 * proxy can use it too; the secret is always passed in explicitly.
 */
import { EncryptJWT, jwtDecrypt } from "jose";

export const SESSION_COOKIE = "rsd_session";
/** Short-lived cookie holding PKCE verifier, state and return path during login. */
export const OAUTH_COOKIE = "rsd_oauth";
export const SESSION_TTL_SECONDS = 8 * 60 * 60;

export type SessionData = {
  userId: string;
  sub: string;
  email: string;
  name: string | null;
  /** `users.session_version` at sign-in. */
  sv: number;
};

async function keyFrom(secret: string): Promise<Uint8Array> {
  if (secret.length < 32) throw new Error("AUTH_SESSION_SECRET must be at least 32 characters");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return new Uint8Array(digest);
}

export async function encryptToken<T extends Record<string, unknown>>(
  payload: T,
  secret: string,
  ttlSeconds: number,
): Promise<string> {
  return new EncryptJWT(payload)
    .setProtectedHeader({ alg: "dir", enc: "A256GCM" })
    .setIssuedAt()
    .setExpirationTime(`${ttlSeconds}s`)
    .encrypt(await keyFrom(secret));
}

/** Returns the payload, or null when the token is missing, tampered with or expired. */
export async function decryptToken<T>(token: string | undefined, secret: string): Promise<T | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtDecrypt(token, await keyFrom(secret));
    return payload as T;
  } catch {
    return null;
  }
}
