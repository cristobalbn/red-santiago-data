/** Fails when something reachable under `src` has no declared permission (decision 028). */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { PERMISSIONS, VIEW_PERMISSIONS } from "@/server/auth/permissions";

import { ACTION_PAGES, findRoute, HANDLER_ACCESS, isGranted, PAGE_ACCESS, SERVER_ACTIONS } from "./access";
import { navItems, NETWORK_PAGES } from "./navigation";

const src = path.resolve(__dirname, "..");
const files = readdirSync(src, { recursive: true, encoding: "utf8" })
  .map((file) => file.replaceAll("\\", "/"))
  .filter((file) => /\.(tsx?|jsx?|mdx)$/.test(file) && !/\.test\.tsx?$/.test(file));
const read = (file: string) => readFileSync(path.join(src, file), "utf8");

/** "app/(platform)/routes/[code]/page.tsx" -> "/routes/[code]". */
const urlOf = (file: string) =>
  file.replace(/^app|\/(page|route)\.[a-z]+$|\/\([^/]+\)/g, "") || "/";

const appFiles = (name: string) => files.filter((file) => new RegExp(`^app/(.*/)?${name}\\.[a-z]+$`).test(file));

describe("every URL declares who may open it", () => {
  it("covers each page", () => {
    expect(appFiles("page").map(urlOf).sort()).toEqual(Object.keys(PAGE_ACCESS).sort());
  });

  it("covers each route handler", () => {
    expect(appFiles("route").map(urlOf).sort()).toEqual(Object.keys(HANDLER_ACCESS).sort());
  });

  it("has no routing convention the table cannot express", () => {
    // Catch-all, parallel and intercepting segments, the pages router and generated metadata routes.
    expect(files.filter((file) => /^app\/.*(\[\.\.\.|\/@|\/\(\.)/.test(file) || file.startsWith("pages/"))).toEqual([]);
    expect(files.filter((file) => /^app\/(.*\/)?(sitemap|robots|manifest|icon|apple-icon|opengraph-image|twitter-image|default)\./.test(file))).toEqual([]);
  });

  it("opens only authentication and health without a session", () => {
    const open = Object.entries({ ...PAGE_ACCESS, ...HANDLER_ACCESS }).filter(([, access]) => access === "public");
    expect(open.map(([url]) => url).sort()).toEqual(["/api/auth/callback", "/api/auth/login", "/api/auth/logout", "/api/health"]);
  });

  it("keeps administration for admin:users alone", () => {
    const admin = Object.entries({ ...PAGE_ACCESS, ...HANDLER_ACCESS }).filter(([url]) => url.includes("admin"));
    expect(admin).toEqual([["/admin", [PERMISSIONS.manageUsers]], ["/admin/security", [PERMISSIONS.manageUsers]]]);
    expect(SERVER_ACTIONS["features/mfa/actions.ts"].permission).toBe(PERMISSIONS.manageUsers);
    expect(SERVER_ACTIONS["features/admin/actions.ts"].permission).toBe(PERMISSIONS.manageUsers);
  });

  it("asks for the same permission as the menu", () => {
    for (const { href, permission } of [...navItems, ...NETWORK_PAGES]) expect(PAGE_ACCESS[href], href).toEqual([permission]);
  });
});

describe("every Server Action declares who may call it", () => {
  const modules = files.filter((file) => /^\s*["']use server["']/m.test(read(file)));

  it("covers each module with the directive, including inline ones", () => {
    expect(modules.sort()).toEqual(Object.keys(SERVER_ACTIONS).sort());
  });

  it.each(Object.entries(SERVER_ACTIONS))("covers each export of %s", async (file, { page, names }) => {
    const exported = [...read(file).matchAll(/^export (?:async function|function|const) (\w+)/gm)].map((match) => match[1]);
    expect(exported.sort()).toEqual([...names].sort());
    expect(read(file)).not.toMatch(/^export (default|\{)/m);
    expect(PAGE_ACCESS).toHaveProperty([page]);
    expect(ACTION_PAGES.has(page)).toBe(true);
  });
});

describe("route matching", () => {
  it.each(["/Admin", "/ADMIN", "/%61dmin", "/admin/", "/admin;x", "/admin.png", "/admin/x", "/routes/a/b", "/api/healthz", "/api/auth/other", "/_next/image"])(
    "treats %s as a URL that does not exist",
    (pathname) => expect(findRoute(pathname)).toBeNull(),
  );

  it("matches dynamic segments", () => {
    expect(findRoute("/stops/PB20")?.pattern).toBe("/stops/[code]");
    expect(findRoute("/routes/101.png")?.pattern).toBe("/routes/[code]");
  });

  it("authorizes an export by its dataset", () => {
    const route = findRoute("/api/network/export")!;
    const may = (query: string) => isGranted(route, [VIEW_PERMISSIONS.routes], new URLSearchParams(query));
    expect(may("dataset=finder")).toBe(true);
    expect(may("dataset=routes")).toBe(false);
    expect(may("")).toBe(false); // the default dataset is `routes`
    expect(may("dataset=constructor")).toBe(true); // the handler answers 400
    expect(isGranted(route, [], new URLSearchParams("dataset=nope"))).toBe(false);
  });
});
