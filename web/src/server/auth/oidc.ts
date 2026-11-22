import "server-only";

import * as oidc from "openid-client";

import { env } from "@/server/env";

let configuration: Promise<oidc.Configuration> | undefined;

/** OIDC discovery against the Cognito user pool (cached per server instance). */
export function oidcConfig(): Promise<oidc.Configuration> {
  const { AUTH_ISSUER, AUTH_CLIENT_ID, AUTH_CLIENT_SECRET } = env();
  configuration ??= oidc.discovery(new URL(AUTH_ISSUER), AUTH_CLIENT_ID, AUTH_CLIENT_SECRET);
  return configuration;
}

export function callbackUrl(): string {
  return new URL("/api/auth/callback", env().APP_URL).toString();
}

/** Cognito managed-login logout endpoint, returning to the app home. */
export function logoutUrl(): string {
  const { AUTH_DOMAIN, AUTH_CLIENT_ID, APP_URL } = env();
  const url = new URL("/logout", AUTH_DOMAIN);
  url.searchParams.set("client_id", AUTH_CLIENT_ID);
  url.searchParams.set("logout_uri", new URL("/", APP_URL).toString());
  return url.toString();
}

/** Only same-origin relative paths are accepted as post-login destinations. */
export function safeReturnTo(value: string | null | undefined): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return "/";
  return value;
}
