import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { encryptToken, SESSION_COOKIE, SESSION_IDLE_SECONDS } from "@/server/auth/session-token";

import { proxy } from "./proxy";

const { userFromToken } = vi.hoisted(() => ({ userFromToken: vi.fn() }));
vi.mock("@/server/auth/current-user", () => ({ userFromToken }));

describe("proxy when the session cannot be checked", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it.each([
    ["a page", "GET", "/admin"],
    ["an API", "GET", "/api/network/lines"],
    ["a Server Action", "POST", "/explorer"],
  ])("answers 503 and lets nothing through to %s", async (_target, method, path) => {
    vi.stubEnv("ORIGIN_VERIFY_SECRET", "");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    userFromToken.mockRejectedValueOnce(new Error("database down"));

    const response = await proxy(new NextRequest(`http://localhost${path}`, {
      method,
      headers: { cookie: `${SESSION_COOKIE}=token` },
    }));

    expect(userFromToken).toHaveBeenLastCalledWith("token");
    expect(response.status).toBe(503);
    // Neither passed on to the route nor rewritten or redirected elsewhere.
    for (const header of ["x-middleware-next", "x-middleware-rewrite", "location"]) {
      expect(response.headers.has(header), header).toBe(false);
    }
    expect(await response.text()).not.toContain("database down");
    expect(log).toHaveBeenCalled();
  });
});

describe("proxy and the idle timeout", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  const secret = "x".repeat(40);
  const request = (token: string) => new NextRequest("http://localhost/overview", { headers: { cookie: `${SESSION_COOKIE}=${token}` } });

  it("renews the cookie of a session in use, only once it has aged", async () => {
    vi.stubEnv("ORIGIN_VERIFY_SECRET", "");
    vi.stubEnv("AUTH_SESSION_SECRET", secret);
    vi.useFakeTimers({ now: new Date("2026-12-13T12:00:00Z"), toFake: ["Date"] });
    userFromToken.mockResolvedValue({ permissions: ["overview:view"] });
    const token = await encryptToken({ userId: "u", sub: "s", email: "a@example.test", name: null, sv: 0 }, secret, SESSION_IDLE_SECONDS);

    expect((await proxy(request(token))).cookies.get(SESSION_COOKIE)).toBeUndefined();
    vi.setSystemTime(Date.now() + 10 * 60 * 1000);
    expect((await proxy(request(token))).cookies.get(SESSION_COOKIE)).toMatchObject({
      httpOnly: true, sameSite: "lax", path: "/", maxAge: SESSION_IDLE_SECONDS,
    });
  });

  it("does not renew a refused session", async () => {
    vi.stubEnv("ORIGIN_VERIFY_SECRET", "");
    userFromToken.mockResolvedValue(null);
    const response = await proxy(request("revoked"));
    expect(response.cookies.get(SESSION_COOKIE)).toBeUndefined();
  });
});
