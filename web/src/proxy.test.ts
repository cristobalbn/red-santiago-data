import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SESSION_COOKIE } from "@/server/auth/session-token";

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
