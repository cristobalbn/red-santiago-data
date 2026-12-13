/**
 * Every declared URL, asked for by every kind of user, through the real proxy.
 * The expected permissions are written out here on purpose: a change in
 * `config/access.ts` has to be repeated, not copied by the test.
 */
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HANDLER_ACCESS, PAGE_ACCESS } from "@/config/access";
import { DEFAULT_ROLES, PERMISSIONS, VIEW_PERMISSIONS } from "@/server/auth/permissions";
import { SESSION_COOKIE } from "@/server/auth/session-token";

import { proxy } from "./proxy";

const { userFromToken } = vi.hoisted(() => ({ userFromToken: vi.fn() }));
vi.mock("@/server/auth/current-user", () => ({ userFromToken }));

type Required = "public" | "session" | readonly string[];

const views = ["network", "network-compare", "network-stops", "network-routes", "network-operators", "network-times", "routes", "overview", "catalog", "quality", "pipelines", "monitoring", "sources"].map((name) => `${name}:view`);
const stopViews = ["network:view", "routes:view"];

/** URL as requested -> [declared pattern, who may open it]. */
const URLS: Record<string, [string, Required]> = {
  "/": ["/", "session"],
  "/admin": ["/admin", ["admin:users"]],
  "/admin/security": ["/admin/security", ["admin:users"]],
  "/api/assistant": ["/api/assistant", ["assistant:use"]],
  "/catalog": ["/catalog", ["catalog:view"]],
  "/catalog/rsd_dev_gold/dim_route": ["/catalog/[database]/[table]", ["catalog:view"]],
  "/explorer": ["/explorer", ["explorer:query"]],
  "/monitoring": ["/monitoring", ["monitoring:view"]],
  "/network": ["/network", ["network:view"]],
  "/network/compare": ["/network/compare", ["network-compare:view"]],
  "/network/operators": ["/network/operators", ["network-operators:view"]],
  "/network/routes": ["/network/routes", ["network-routes:view"]],
  "/network/stops": ["/network/stops", ["network-stops:view"]],
  "/network/times": ["/network/times", ["network-times:view"]],
  "/overview": ["/overview", ["overview:view"]],
  "/pipelines": ["/pipelines", ["pipelines:view"]],
  "/quality": ["/quality", ["quality:view"]],
  "/quarantine": ["/quarantine", ["quarantine:review"]],
  "/routes": ["/routes", ["routes:view"]],
  "/routes/101": ["/routes/[code]", ["routes:view"]],
  "/sources": ["/sources", ["sources:view"]],
  "/stops/PB20": ["/stops/[code]", stopViews],
  "/api/auth/callback": ["/api/auth/callback", "public"],
  "/api/auth/login": ["/api/auth/login", "public"],
  "/api/auth/logout": ["/api/auth/logout", "public"],
  "/api/health": ["/api/health", "public"],
  "/api/network/export?dataset=overview": ["/api/network/export", ["network:view"]],
  "/api/network/export?dataset=compare": ["/api/network/export", ["network-compare:view"]],
  "/api/network/export?dataset=stops": ["/api/network/export", ["network-stops:view"]],
  "/api/network/export?dataset=routes": ["/api/network/export", ["network-routes:view"]],
  "/api/network/export?dataset=operators": ["/api/network/export", ["network-operators:view"]],
  "/api/network/export?dataset=finder": ["/api/network/export", ["routes:view"]],
  "/api/network/export": ["/api/network/export", ["network-routes:view"]],
  "/api/network/lines": ["/api/network/lines", ["network:view"]],
  "/api/network/stops/PB20": ["/api/network/stops/[code]", stopViews],
};

const role = (name: string): string[] => DEFAULT_ROLES.find((item) => item.name === name)!.permissions;

const PROFILES: Record<string, string[]> = {
  admin: role("admin"),
  analyst: role("analyst"),
  viewer: role("viewer"),
  "role without permissions": [],
  // One area per permission: each must open its own URLs and nothing else.
  ...Object.fromEntries([...Object.values(PERMISSIONS), ...Object.values(VIEW_PERMISSIONS)].map((permission) => [`only ${permission}`, [permission]])),
};

async function ask(url: string, method = "GET") {
  const response = await proxy(new NextRequest(`http://localhost${url}`, { method, headers: { cookie: `${SESSION_COOKIE}=token` } }));
  if (response.headers.get("x-middleware-next") === "1") return "allowed";
  if (response.headers.get("x-middleware-rewrite")?.endsWith("/_missing")) return "not found";
  const location = response.headers.get("location");
  if (location && new URL(location).pathname === "/api/auth/login") return "sign in";
  return `unexpected ${response.status}`;
}

beforeEach(() => {
  vi.stubEnv("ORIGIN_VERIFY_SECRET", "");
  vi.stubEnv("APP_URL", "http://localhost");
});

afterEach(() => vi.unstubAllEnvs());

it("lists every declared URL and every view permission", () => {
  const declared = Object.keys({ ...PAGE_ACCESS, ...HANDLER_ACCESS }).sort();
  expect([...new Set(Object.values(URLS).map(([pattern]) => pattern))].sort()).toEqual(declared);
  expect(Object.values(VIEW_PERMISSIONS).sort()).toEqual([...views].sort());
});

describe.each(Object.entries(PROFILES))("%s", (_name, permissions) => {
  it("opens exactly what its permissions allow", async () => {
    userFromToken.mockResolvedValue({ permissions });
    const expected: Record<string, string> = {};
    const actual: Record<string, string> = {};
    for (const [url, [, required]] of Object.entries(URLS)) {
      const granted = typeof required === "string" || required.some((permission) => permissions.includes(permission));
      expected[url] = granted ? "allowed" : "not found";
      actual[url] = await ask(url);
    }
    expect(actual).toEqual(expected);
  });
});

it("lets a POST reach the one handler that takes it, only with its permission", async () => {
  userFromToken.mockResolvedValue({ permissions: PROFILES.admin });
  expect(await ask("/api/assistant", "POST")).toBe("allowed");
  expect((await ask("/api/assistant", "DELETE"))).toBe("unexpected 404");
  userFromToken.mockResolvedValue({ permissions: PROFILES.viewer });
  expect(await ask("/api/assistant", "POST")).toBe("unexpected 404");
});

it("sends anyone without a valid session to sign in, whether or not the URL exists", async () => {
  userFromToken.mockResolvedValue(null);
  for (const [url, [, required]] of Object.entries({ ...URLS, "/does-not-exist": ["", ["admin:users"]] as [string, Required] })) {
    expect(await ask(url), url).toBe(required === "public" ? "allowed" : "sign in");
  }
});

it("accepts no write outside a declared Server Action, even from an administrator", async () => {
  userFromToken.mockResolvedValue({ permissions: PROFILES.admin });
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    for (const url of ["/overview", "/admin", "/api/network/lines"]) {
      const response = await proxy(new NextRequest(`http://localhost${url}`, { method, headers: { cookie: `${SESSION_COOKIE}=token` } }));
      expect(response.status, `${method} ${url}`).toBe(404);
    }
  }
});
