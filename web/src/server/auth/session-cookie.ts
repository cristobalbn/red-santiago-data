/** Attributes of the session cookie, shared with the proxy. */
export function sessionCookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.APP_URL?.startsWith("https://") ?? false,
    sameSite: "lax" as const,
    path: "/",
    maxAge,
  };
}
