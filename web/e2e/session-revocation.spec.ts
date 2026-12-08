import { randomUUID } from "node:crypto";

import { type APIRequestContext, expect, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { encryptToken, SESSION_COOKIE, SESSION_TTL_SECONDS } from "../src/server/auth/session-token";
import { roles, userRoles, users } from "../src/server/db/schema";
import { appUrl, testEnv } from "./environment";

const secretData = "catalog_fixture_dataset_description";

/** The catalogue as a document and as an RSC stream, plus a data API. */
async function reads(request: APIRequestContext, cookie: string) {
  const headers = { cookie: `${SESSION_COOKIE}=${cookie}` };
  const api = await request.get("/api/network/lines", { headers, maxRedirects: 0 });
  const html = await request.get("/catalog", { headers, maxRedirects: 0 });
  // Next may first redirect an RSC request to the same path with a cache-busting parameter.
  // Followed by hand: an automatic redirect would drop the manual cookie header.
  const options = { headers: { ...headers, RSC: "1" }, maxRedirects: 0 };
  let rsc = await request.get("/catalog", options);
  const location = rsc.headers().location;
  if (location && new URL(location, appUrl).searchParams.has("_rsc")) {
    rsc = await request.get(new URL(location, appUrl).href, options);
  }
  return { api: api.status(), html: (await html.text()).includes(secretData), rsc: (await rsc.text()).includes(secretData) };
}

const allowed = { api: 200, html: true, rsc: true };
// Sent to sign in before anything is read.
const denied = { api: 307, html: false, rsc: false };

test("una cookie copiada deja de servir al cerrar sesión en HTML, RSC y API", async ({ playwright }) => {
  const pool = new Pool({ connectionString: testEnv.DATABASE_URL });
  const db = drizzle(pool);
  const account = { userId: randomUUID(), sub: randomUUID(), email: `${randomUUID()}@example.test`, name: null, sv: 0 };
  // No cookie jar: each request sends only the copied cookie.
  const request = await playwright.request.newContext({ baseURL: appUrl });
  try {
    await db.insert(users).values({ id: account.userId, cognitoSub: account.sub, email: account.email });
    const [viewer] = await db.select().from(roles).where(eq(roles.name, "viewer"));
    await db.insert(userRoles).values({ userId: account.userId, roleId: viewer.id });
    const copied = await encryptToken(account, testEnv.AUTH_SESSION_SECRET, SESSION_TTL_SECONDS);
    expect(await reads(request, copied)).toEqual(allowed);

    const logout = await request.post("/api/auth/logout", {
      headers: { cookie: `${SESSION_COOKIE}=${copied}` },
      maxRedirects: 0,
    });
    expect(logout.status()).toBe(303);
    expect(await reads(request, copied)).toEqual(denied);
  } finally {
    try {
      await request.dispose();
      await db.delete(users).where(eq(users.id, account.userId));
    } finally {
      await pool.end();
    }
  }
});
