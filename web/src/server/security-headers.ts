/**
 * CSP set by the proxy, because the Cognito domain is only known at runtime.
 * `unsafe-inline` stays: nonces would force every page to render without the
 * static shell (decision 028). The other security headers are in next.config.ts.
 */
export function contentSecurityPolicy(authDomain: string | undefined, development: boolean): string {
  const tiles = "https://tiles.openfreemap.org";
  // Signing out posts a form that redirects to Cognito, and form-action covers the redirect.
  const auth = authDomain && URL.canParse(authDomain) ? ` ${new URL(authDomain).origin}` : "";
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${development ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${tiles}`,
    "font-src 'self'",
    `connect-src 'self' ${tiles}${development ? " ws:" : ""}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
    `form-action 'self'${auth}`,
  ].join("; ");
}
