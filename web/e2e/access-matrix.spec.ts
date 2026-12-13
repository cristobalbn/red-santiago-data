/**
 * Decision 028: for every URL and Server Action in the access table, whoever lacks
 * the permission gets the same answer as for a URL that does not exist.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { type APIRequestContext, expect, request as playwrightRequest, test } from "@playwright/test";
import { count, eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { EXPORT_PERMISSIONS, findRoute, HANDLER_ACCESS, isGranted, PAGE_ACCESS, POST_HANDLERS, SERVER_ACTIONS } from "../src/config/access";
import { visibleNavHrefs } from "../src/config/navigation";
import { AREA_PAGES, DEFAULT_ROLES, PERMISSIONS } from "../src/server/auth/permissions";
import { encryptToken, SESSION_COOKIE, SESSION_TTL_SECONDS } from "../src/server/auth/session-token";
import { auditLogs, invitations, roles, userRoles, users } from "../src/server/db/schema";
import { appUrl, testEnv } from "./environment";

type Profile = { name: string; permissions: readonly string[] | null; cookie: string | null };

const SAMPLES: Record<string, string> = { database: "rsd_dev_gold", table: "dim_route" };
const CODES: Record<string, string> = { "/routes/[code]": "101", "/stops/[code]": "PB20", "/api/network/stops/[code]": "PB20" };
const concrete = (pattern: string) => pattern.replace(/\[([^\]]+)\]/g, (_, name) => SAMPLES[name] ?? CODES[pattern]);

const protectedUrls = [
  ...Object.entries({ ...PAGE_ACCESS, ...HANDLER_ACCESS })
    .filter(([, access]) => access !== "public")
    .map(([pattern]) => concrete(pattern)),
  ...Object.keys(EXPORT_PERMISSIONS).map((dataset) => `/api/network/export?dataset=${dataset}`),
  "/api/network/export?dataset=nope",
];

const MISSING = "/no-existe";

const RSC: Record<string, string> = { RSC: "1" };
const headerVariants: Record<string, Record<string, string>> = {
  document: {},
  rsc: RSC,
  prefetch: { ...RSC, "Next-Router-Prefetch": "1" },
  "segment prefetch": { ...RSC, "Next-Router-Prefetch": "1", "Next-Router-Segment-Prefetch": "/_tree" },
  "middleware bypass": { "x-middleware-subrequest": "src/proxy:src/proxy:src/proxy:src/proxy:src/proxy" },
};

/** Ways of spelling a path that must not open it. */
function spellings(url: string): string[] {
  const [path, query] = url.split("?");
  const suffix = query ? `?${query}` : "";
  const last = path.slice(path.lastIndexOf("/") + 1);
  return [
    `${path.toUpperCase()}${suffix}`,
    `${path.slice(0, -last.length)}%${last.charCodeAt(0).toString(16)}${last.slice(1)}${suffix}`,
    `${path}/${suffix}`,
    `/${path}${suffix}`,
    `${path}.png${suffix}`,
    `${path}.rsc${suffix}`,
    `${path}.segments/_tree.segment.rsc${suffix}`,
    `${path};x${suffix}`,
    `${path}%2F${suffix}`,
    `${url}${query ? "&" : "?"}_rsc=x&next=%2Fadmin&role=admin`,
  ];
}

const pool = new Pool({ connectionString: testEnv.DATABASE_URL });
const db = drizzle(pool);
const created = { users: [] as string[], roles: [] as string[] };
const profiles: Profile[] = [];

const cookieFor = async (userId: string, sv = 0, secret: string = testEnv.AUTH_SESSION_SECRET) =>
  encryptToken({ userId, sub: userId, email: "matrix@example.test", name: null, sv }, secret, SESSION_TTL_SECONDS);

async function account(roleId: string | null, active = true): Promise<string> {
  const id = randomUUID();
  await db.insert(users).values({ id, cognitoSub: id, email: `${id}@example.test`, isActive: active });
  created.users.push(id);
  if (roleId) await db.insert(userRoles).values({ userId: id, roleId });
  return id;
}

async function area(permissions: string[]): Promise<string> {
  const [role] = await db.insert(roles)
    .values({ name: `matrix_${randomUUID()}`, description: "Matriz de acceso", permissions, baseRole: "analyst" })
    .returning({ id: roles.id });
  created.roles.push(role.id);
  return role.id;
}

test.beforeAll(async () => {
  await db.insert(roles).values(DEFAULT_ROLES).onConflictDoNothing();
  const base = new Map((await db.select().from(roles).where(inArray(roles.name, ["admin", "analyst", "viewer"]))).map((role) => [role.name, role]));
  const admin = await account(base.get("admin")!.id);

  const signedOut: [string, string | null][] = [
    ["anonymous", null],
    ["forged cookie", await cookieFor(admin, 0, "another-secret-of-at-least-32-characters")],
    ["without role", await cookieFor(await account(null))],
    ["inactive", await cookieFor(await account(base.get("admin")!.id, false))],
    ["revoked session", await cookieFor(admin, 99)],
    ["deleted user", await cookieFor(randomUUID())],
  ];
  for (const [name, cookie] of signedOut) profiles.push({ name, cookie, permissions: null });

  for (const role of base.values()) {
    const userId = role.name === "admin" ? admin : await account(role.id);
    profiles.push({ name: role.name, permissions: role.permissions, cookie: await cookieFor(userId) });
  }
  // One area per page that can be granted, plus an empty one.
  for (const permissions of [[], ...AREA_PAGES.map((page) => [page])]) {
    const userId = await account(await area(permissions));
    profiles.push({ name: `area ${permissions.join() || "empty"}`, permissions, cookie: await cookieFor(userId) });
  }
});

test.afterAll(async () => {
  try {
    if (created.users.length) {
      await db.delete(auditLogs).where(inArray(auditLogs.userId, created.users));
      await db.delete(userRoles).where(inArray(userRoles.userId, created.users));
      await db.delete(users).where(inArray(users.id, created.users));
    }
    if (created.roles.length) await db.delete(roles).where(inArray(roles.id, created.roles));
  } finally {
    await pool.end();
  }
});

const client = (profile: Profile) => playwrightRequest.newContext({
  baseURL: appUrl,
  extraHTTPHeaders: profile.cookie ? { cookie: `${SESSION_COOKIE}=${profile.cookie}` } : {},
});

type Answer = { status: number; headers: Record<string, string>; body: string };

/** What a caller can observe, without what changes between any two requests. */
async function ask(context: APIRequestContext, url: string, options: Parameters<APIRequestContext["fetch"]>[1] = {}): Promise<Answer> {
  const response = await context.fetch(url.startsWith("//") ? `${appUrl}${url}` : url, { maxRedirects: 0, ...options });
  const headers = { ...response.headers() };
  for (const name of ["date", "keep-alive", "connection", "age"]) delete headers[name];
  return { status: response.status(), headers, body: await response.text() };
}

const signedIn = () => profiles.filter((profile) => profile.permissions !== null);
const signedOut = () => profiles.filter((profile) => profile.permissions === null);
const may = (profile: Profile, url: string) => {
  const { pathname, searchParams } = new URL(url, appUrl);
  return isGranted(findRoute(pathname)!, profile.permissions!, searchParams);
};

// Nothing here needs a map, and rendering them in software can leave headless Chromium without animation frames,
// which React needs to reveal streamed content.
test.use({ launchOptions: { args: ["--disable-webgl", "--disable-3d-apis"] } });

test("denied pages, APIs and exports answer exactly like a URL that does not exist", async () => {
  test.setTimeout(300_000);
  for (const profile of signedIn()) {
    const context = await client(profile);
    for (const [variant, headers] of Object.entries(headerVariants)) {
      const missing = await ask(context, MISSING, { headers });
      expect(missing.status, variant).toBe(404);
      for (const url of protectedUrls) {
        const answer = await ask(context, url, { headers });
        const label = `${profile.name} · ${variant} · ${url}`;
        if (!may(profile, url)) expect(answer, label).toEqual(missing);
        // Positive control. The unknown dataset is a 400 for who may export; "/" redirects while streaming.
        else if (variant === "document" && url !== "/") expect(answer.status, label).toBe(POST_HANDLERS.has(url) ? 405 : url.endsWith("dataset=nope") ? 400 : 200);
      }
    }
    for (const method of ["HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
      const missing = await ask(context, MISSING, { method });
      for (const url of protectedUrls.filter((candidate) => !may(profile, candidate))) {
        expect(await ask(context, url, { method }), `${profile.name} · ${method} · ${url}`).toEqual(missing);
      }
    }
    await context.dispose();
  }
});

test("a granted URL serves only reads", async () => {
  const admin = profiles.find((profile) => profile.name === "admin")!;
  const context = await client(admin);
  for (const method of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
    const missing = await ask(context, MISSING, { method });
    expect(missing.status).toBe(404);
    // The handler that takes a POST refuses one without its origin; its own test covers the rest.
    for (const url of protectedUrls) {
      if (method === "POST" && POST_HANDLERS.has(url)) expect((await ask(context, url, { method })).status).toBe(403);
      else expect(await ask(context, url, { method }), `${method} ${url}`).toEqual(missing);
    }
  }
  await context.dispose();
});

/** The path being asked for is the only thing a redirect may echo. */
const anonymized = (answer: Answer, url: string) => {
  const returnTo = new URLSearchParams({ returnTo: url }).toString();
  return { ...answer, headers: { ...answer.headers, location: answer.headers.location?.replace(returnTo, "returnTo=X") }, body: answer.body.replace(returnTo, "returnTo=X") };
};

test("without a valid session every URL, existing or not, goes to sign in", async () => {
  test.setTimeout(120_000);
  for (const profile of signedOut()) {
    const context = await client(profile);
    for (const headers of [headerVariants.document, headerVariants["segment prefetch"]]) {
      const missing = anonymized(await ask(context, MISSING, { headers }), MISSING);
      expect(missing.status, profile.name).toBe(307);
      expect(missing.headers.location, profile.name).toContain("/api/auth/login?returnTo=X");
      for (const url of protectedUrls) {
        expect(anonymized(await ask(context, url, { headers }), url), `${profile.name} · ${url}`).toEqual(missing);
      }
    }
    for (const url of ["/admin", "/explorer"]) {
      expect((await ask(context, url, { method: "POST", headers: { "next-action": "0".repeat(42) } })).status).toBe(307);
    }
    await context.dispose();
  }
});

test("re-spelled URLs open nothing", async () => {
  test.setTimeout(300_000);
  // A viewer is denied administration and the explorer; an empty area is denied everything.
  for (const profile of signedIn().filter(({ name }) => name === "viewer" || name === "area empty")) {
    const context = await client(profile);
    for (const url of protectedUrls.filter((candidate) => candidate !== "/" && !may(profile, candidate))) {
      for (const spelling of spellings(url)) {
        for (const headers of [headerVariants.document, headerVariants.rsc]) {
          let answer = await ask(context, spelling, { headers });
          // Next redirects some spellings to their canonical form, existing or not.
          for (let hops = 0; hops < 3 && answer.status >= 300 && answer.status < 400; hops++) {
            answer = await ask(context, new URL(answer.headers.location, appUrl).href, { headers });
          }
          const label = `${profile.name} · ${spelling}`;
          // Segment and `.rsc` spellings address the route itself: still the 404 of a missing one.
          expect(answer.status, label).toBe(404);
          expect(answer.body, label).not.toMatch(/Administración|Explorador|Parque Recoleta|catalog_fixture/);
        }
      }
    }
    await context.dispose();
  }
});

test("no page links to one its viewer cannot open", async ({ browser }) => {
  test.setTimeout(600_000);
  const context = await browser.newContext({ baseURL: appUrl });
  const page = await context.newPage();
  const network = await context.newCDPSession(page);
  // Keep the browser cache for immutable app chunks as profiles navigate.
  await network.send("Network.enable");
  await network.send("Network.setBlockedURLs", { urls: ["https://tiles.openfreemap.org/*"] });
  for (const profile of signedIn()) {
    await context.addCookies([{ name: SESSION_COOKIE, value: profile.cookie!, url: appUrl }]);
    for (const url of ["/", ...Object.keys(PAGE_ACCESS).map(concrete).filter((candidate) => candidate !== "/" && may(profile, candidate))]) {
      await page.goto(url, { waitUntil: "commit" });
      // The streamed home redirect can start after the first document loads.
      if (url === "/") {
        const [landing] = visibleNavHrefs(profile.permissions ?? []);
        if (landing) await expect(page).toHaveURL(`${appUrl}${landing}`);
        else await expect(page.getByText("Sin secciones disponibles")).toBeVisible();
      }
      // Not "networkidle": a map with its tiles blocked keeps retrying for a long time.
      await expect(page.locator("main [data-slot=skeleton]")).toHaveCount(0);
      const links = await page.locator("a[href^='/']").evaluateAll((anchors) => anchors.map((anchor) => anchor.getAttribute("href")!));
      const denied = links.filter((href) => {
        const target = findRoute(new URL(href, appUrl).pathname);
        return !target || !may(profile, href);
      });
      expect(denied, `${profile.name} · ${url}`).toEqual([]);
    }
  }
  await context.close();
});

type Manifest = { node: Record<string, { exportedName?: string; filename?: string; workers: Record<string, { exportedName?: string; filename?: string }> }> };

function buildActions() {
  const manifest = JSON.parse(readFileSync(".next/server/server-reference-manifest.json", "utf8")) as Manifest;
  return Object.entries(manifest.node).map(([id, entry]) => {
    const worker = Object.values(entry.workers)[0];
    return {
      id,
      name: entry.exportedName ?? worker.exportedName!,
      file: (entry.filename ?? worker.filename!).replace(/^.*src\//, ""),
    };
  });
}

test("the build holds no Server Action outside the table", async () => {
  const declared = Object.entries(SERVER_ACTIONS).flatMap(([file, { names }]) => names.map((name) => `${file}#${name}`));
  expect(buildActions().map(({ file, name }) => `${file}#${name}`).sort()).toEqual(declared.sort());
});

async function writes() {
  const [audit] = await db.select({ rows: count() }).from(auditLogs).where(inArray(auditLogs.userId, created.users));
  const [invited] = await db.select({ rows: count() }).from(invitations).where(eq(invitations.email, "intruso@example.test"));
  return { audit: audit.rows, invited: invited.rows };
}

test("posting a Server Action without permission is like posting one that does not exist", async () => {
  test.setTimeout(300_000);
  const before = await writes();
  const bogus = "0".repeat(42);
  const call = (context: APIRequestContext, url: string, id: string) => ask(context, url, {
    method: "POST",
    headers: { "next-action": id, accept: "text/x-component", "content-type": "text/plain;charset=UTF-8", origin: appUrl },
    data: JSON.stringify([{ status: "idle" }, {}]),
  });
  const form = (context: APIRequestContext, url: string, id: string) => ask(context, url, {
    method: "POST",
    headers: { origin: appUrl },
    multipart: { [`$ACTION_ID_${id}`]: "", email: "intruso@example.test", role: "admin", sql: "select 1" },
  });

  for (const profile of signedIn().filter(({ permissions }) => !permissions!.includes(PERMISSIONS.manageUsers))) {
    const context = await client(profile);
    const missing = await call(context, MISSING, bogus);
    expect(missing.status).toBe(404);
    const missingForm = await form(context, MISSING, bogus);
    for (const { id, file, name } of buildActions()) {
      const { permission, page } = SERVER_ACTIONS[file];
      if (profile.permissions!.includes(permission)) continue;
      // Its own page, the root and every other page the profile may open (Next would forward it).
      const targets = [page, ...Object.keys(PAGE_ACCESS).map(concrete).filter((url) => may(profile, url))];
      for (const url of targets) {
        const label = `${profile.name} · ${name} · ${url}`;
        expect(await call(context, url, id), label).toEqual(missing);
        expect(await form(context, url, id), `${label} (form)`).toEqual(missingForm);
      }
    }
    await context.dispose();
  }
  expect(await writes()).toEqual(before);
});

test("an action is accepted only on its own page", async () => {
  const admin = profiles.find((profile) => profile.name === "admin")!;
  const context = await client(admin);
  const query = buildActions().find(({ name }) => name === "runQueryAction")!;
  const post = (url: string) => ask(context, url, {
    method: "POST",
    headers: { "next-action": query.id, accept: "text/x-component", "content-type": "text/plain;charset=UTF-8", origin: appUrl },
    data: "[]",
  });
  expect((await post("/admin")).status).toBe(404);
  // Its own page runs it, and arguments that are not the form are rejected as input, not as a crash.
  expect((await post("/explorer")).status).toBe(200);
  await context.dispose();
});
