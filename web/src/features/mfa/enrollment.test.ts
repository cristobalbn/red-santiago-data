/** The whole enrollment with a simulated Cognito: sign-in again, key, code. */
import { inspect } from "node:util";

import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET } from "@/app/api/auth/callback/route";
import { MFA_COOKIE } from "@/server/auth/mfa";
import { PERMISSIONS } from "@/server/auth/permissions";
import { decryptToken, encryptToken, OAUTH_COOKIE, SESSION_COOKIE } from "@/server/auth/session-token";

import { confirmTotpAction, generateTotpKeyAction, startMfaSignInAction } from "./actions";

const SECRET = "test-only-secret-with-32-characters!";
const TOKEN = "cognito-access-token-fixture";
const KEY = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";

const mocks = vi.hoisted(() => ({
  jar: new Map<string, string>(),
  written: [] as { name: string; value: string; options: { path?: string; maxAge?: number; httpOnly?: boolean } }[],
  audit: vi.fn(),
  userFromToken: vi.fn(),
  grant: vi.fn(),
  authorizationUrl: vi.fn(),
  redirect: vi.fn(),
  createSession: vi.fn(),
  login: vi.fn(),
  send: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (mocks.jar.has(name) ? { name, value: mocks.jar.get(name) } : undefined),
    set: (name: string, value: string, options: object) => { mocks.written.push({ name, value, options }); },
  }),
}));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect, notFound: vi.fn() }));
vi.mock("openid-client", () => ({
  authorizationCodeGrant: mocks.grant,
  buildAuthorizationUrl: mocks.authorizationUrl,
  randomPKCECodeVerifier: () => "verifier",
  randomState: () => "state",
  calculatePKCECodeChallenge: async () => "challenge",
}));
vi.mock("@/server/auth/oidc", () => ({
  oidcConfig: vi.fn(),
  callbackUrl: () => "http://localhost/api/auth/callback",
  safeReturnTo: () => "/",
}));
vi.mock("@/server/auth/current-user", () => ({ userFromToken: mocks.userFromToken }));
vi.mock("@/server/auth/users", () => ({ revokeSessions: vi.fn(), upsertUserOnLogin: mocks.login }));
vi.mock("@/server/audit", () => ({ tryAudit: mocks.audit }));
vi.mock("@/server/env", () => ({
  env: () => ({
    APP_URL: "http://localhost",
    AUTH_SESSION_SECRET: SECRET,
    AUTH_ISSUER: "https://example.test/pool",
    AWS_REGION: "us-east-2",
  }),
}));
vi.mock("@aws-sdk/client-cognito-identity-provider", () => {
  const command = (name: string) => class {
    name = name;
    constructor(readonly input: object) {}
  };
  return {
    CognitoIdentityProviderClient: class { send = mocks.send; },
    AssociateSoftwareTokenCommand: command("associate"),
    VerifySoftwareTokenCommand: command("verify"),
    SetUserMFAPreferenceCommand: command("prefer"),
  };
});

const admin = { id: "admin-id", email: "admin@example.test", sessionVersion: 3, permissions: [PERMISSIONS.manageUsers] };
const idle = { status: "idle" } as const;
const sent = () => mocks.send.mock.calls.map(([command]) => command.name);
const audited = () => mocks.audit.mock.calls.map(([entry]) => entry.action);
const code = (value: string) => {
  const form = new FormData();
  form.set("code", value);
  return form;
};

const now = () => Math.floor(Date.now() / 1000);

/** `age`: how long before the challenge started the password was typed (negative: after). */
async function signedInAgain({ sub = "admin-sub", mfaUserId = admin.id, age = -1 } = {}) {
  const startedAt = now();
  const pending = { verifier: "v", state: "s", returnTo: "/", mfaUserId, startedAt };
  mocks.jar.set(OAUTH_COOKIE, await encryptToken(pending, SECRET, 60, "oauth"));
  mocks.grant.mockResolvedValue({ access_token: TOKEN, claims: () => ({ sub, email: admin.email, auth_time: startedAt - age }) });
  return callback();
}

function callback() {
  const request = new NextRequest("http://localhost/api/auth/callback?code=fixture", {
    headers: { cookie: `${OAUTH_COOKIE}=${mocks.jar.get(OAUTH_COOKIE)}` },
  });
  return GET(request);
}

/** Puts the cookie the callback issued where the next request will send it. */
async function enrolling() {
  const response = await signedInAgain();
  mocks.jar.set(MFA_COOKIE, response.cookies.get(MFA_COOKIE)!.value);
}

describe("TOTP enrollment", () => {
  let logged: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    vi.clearAllMocks();
    mocks.jar.clear();
    mocks.written.length = 0;
    const session = { userId: admin.id, sub: "admin-sub", email: admin.email, name: null, sv: 3 };
    mocks.jar.set(SESSION_COOKIE, await encryptToken(session, SECRET, 60));
    mocks.userFromToken.mockResolvedValue(admin);
    mocks.audit.mockResolvedValue(true);
    mocks.send.mockImplementation(async (command: { name: string }) =>
      command.name === "associate" ? { SecretCode: KEY } : { Status: "SUCCESS" });
    logged = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    // Neither the token nor the secret may reach a log or the audit trail.
    const traces = inspect([logged.mock.calls, mocks.audit.mock.calls], { depth: Infinity });
    expect(traces).not.toContain(TOKEN);
    expect(traces).not.toContain(KEY);
    logged.mockRestore();
  });

  it("asks Cognito for a new password entry with the user admin scope", async () => {
    mocks.authorizationUrl.mockReturnValue(new URL("https://auth.example.test/oauth2/authorize"));
    await startMfaSignInAction();

    expect(mocks.authorizationUrl.mock.calls[0][1]).toMatchObject({
      scope: "openid email aws.cognito.signin.user.admin",
      prompt: "login",
      code_challenge_method: "S256",
    });
    expect(mocks.written).toEqual([expect.objectContaining({ name: OAUTH_COOKIE })]);
    expect(mocks.redirect).toHaveBeenCalledWith("https://auth.example.test/oauth2/authorize");
  });

  it("keeps the token only in a short encrypted cookie, without opening a session", async () => {
    const response = await signedInAgain();

    expect(response.headers.get("location")).toBe("http://localhost/admin/security");
    expect(mocks.grant.mock.calls[0][2]).toMatchObject({ maxAge: 300 });
    const cookie = response.cookies.get(MFA_COOKIE)!;
    expect(cookie).toMatchObject({ httpOnly: true, path: "/admin/security", maxAge: 300 });
    expect(cookie.value).not.toContain(TOKEN);
    expect(mocks.login).not.toHaveBeenCalled();
  });

  it.each([
    ["another Cognito account", { sub: "someone-else" }],
    ["another local user", { mfaUserId: "other-id" }],
  ])("refuses the token of %s", async (_case, sign) => {
    const response = await signedInAgain(sign);

    expect(response.status).toBe(403);
    expect(response.cookies.get(MFA_COOKIE)).toBeUndefined();
  });

  it("refuses the token when the account is no longer an administrator", async () => {
    mocks.userFromToken.mockResolvedValue({ ...admin, permissions: [] });
    const response = await signedInAgain();

    expect(response.status).toBe(403);
    expect(response.cookies.get(MFA_COOKIE)).toBeUndefined();
  });

  it("logs only allowed codes when the token response is rejected", async () => {
    // openid-client attaches the whole token response to the error it throws.
    const rejected = Object.assign(new Error(`invalid response ${TOKEN}`), {
      code: "OAUTH_INVALID_RESPONSE",
      error: `echo ${TOKEN}`,
      cause: { body: { access_token: TOKEN, refresh_token: "refresh-fixture" } },
    });
    mocks.jar.set(OAUTH_COOKIE, await encryptToken({ verifier: "v", state: "s", returnTo: "/" }, SECRET, 60, "oauth"));
    mocks.grant.mockRejectedValue(rejected);

    expect((await callback()).status).toBe(400);
    expect(logged.mock.calls).toEqual([["OIDC callback failed", { code: "OAUTH_INVALID_RESPONSE" }]]);
  });

  it("accepts each cookie only for what it was issued for", async () => {
    const response = await signedInAgain();
    const enrollment = response.cookies.get(MFA_COOKIE)!.value;
    const session = mocks.jar.get(SESSION_COOKIE)!;

    expect(await decryptToken(enrollment, SECRET)).toBeNull();
    expect(await decryptToken(mocks.jar.get(OAUTH_COOKIE), SECRET)).toBeNull();
    expect(await decryptToken(session, SECRET, "oauth")).toBeNull();
    expect(await decryptToken(session, SECRET, "mfa")).toBeNull();
    expect(await decryptToken(session, SECRET)).toMatchObject({ userId: admin.id });
  });

  it("rejects a session cookie without the whole session", async () => {
    expect(await decryptToken(await encryptToken({ userId: admin.id, sv: 3 }, SECRET, 60), SECRET)).toBeNull();
  });

  it("refuses a password typed before the enrollment started, however recently", async () => {
    const response = await signedInAgain({ age: 60 });

    expect(response.status).toBe(403);
    expect(response.cookies.get(MFA_COOKIE)).toBeUndefined();
  });

  it.each([
    ["the permission is revoked", { permissions: [] }],
    ["the sessions are revoked", { sessionVersion: 4 }],
  ])("does not set the preference if %s while Cognito verifies the code", async (_case, change) => {
    await enrolling();
    mocks.send.mockImplementationOnce(async () => {
      mocks.userFromToken.mockResolvedValue({ ...admin, ...change });
      return { Status: "SUCCESS" };
    });

    expect((await confirmTotpAction(idle, code("123456"))).status).toBe("partial");
    expect(sent()).toEqual(["verify"]);
    expect(audited()).toEqual(["auth.mfa_totp_failed"]);
  });

  it("gives the key once, then activates and prefers TOTP", async () => {
    await enrolling();

    const key = await generateTotpKeyAction();
    expect(key).toMatchObject({ status: "key", secret: KEY });
    expect((await confirmTotpAction(idle, code("123456"))).status).toBe("ok");

    expect(sent()).toEqual(["associate", "verify", "prefer"]);
    expect(mocks.send.mock.calls[2][0].input).toEqual({
      AccessToken: TOKEN,
      SoftwareTokenMfaSettings: { Enabled: true, PreferredMfa: true },
    });
    expect(audited()).toEqual(["auth.mfa_totp_requested", "auth.mfa_totp_enabled"]);
    expect(mocks.written).toEqual([expect.objectContaining({ name: MFA_COOKIE, value: "" })]);
  });

  it("audits a wrong code and lets the administrator try again", async () => {
    await enrolling();
    mocks.send.mockRejectedValueOnce(Object.assign(new Error("mismatch"), { name: "CodeMismatchException" }));

    expect((await confirmTotpAction(idle, code("000000"))).status).toBe("error");
    expect(sent()).toEqual(["verify"]);
    expect(audited()).toEqual(["auth.mfa_totp_failed"]);
    expect(mocks.written).toEqual([]);
  });

  it("reports a verified code whose preference Cognito did not confirm as partial", async () => {
    await enrolling();
    mocks.send.mockResolvedValueOnce({ Status: "SUCCESS" }).mockRejectedValueOnce(new Error("unavailable"));

    expect((await confirmTotpAction(idle, code("123456"))).status).toBe("partial");
    expect(mocks.audit.mock.calls[0][0].metadata).toMatchObject({ result: "partial" });
    expect(mocks.written).toEqual([]);
  });

  it.each([
    ["there was no new sign-in", () => mocks.jar.delete(MFA_COOKIE)],
    ["the sessions were revoked since", () => mocks.userFromToken.mockResolvedValue({ ...admin, sessionVersion: 4 })],
  ])("calls Cognito for nothing when %s", async (_case, change) => {
    await enrolling();
    change();

    expect((await generateTotpKeyAction()).status).toBe("error");
    expect((await confirmTotpAction(idle, code("123456"))).status).toBe("error");
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("does not ask Cognito for a key it could not record", async () => {
    await enrolling();
    mocks.audit.mockResolvedValue(false);

    expect((await generateTotpKeyAction()).status).toBe("error");
    expect(mocks.send).not.toHaveBeenCalled();
  });
});
