import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { VIEW_PERMISSIONS } from "../src/server/auth/permissions";
import { encryptToken, SESSION_COOKIE, SESSION_TTL_SECONDS } from "../src/server/auth/session-token";
import { auditLogs, roles, userRoles, users } from "../src/server/db/schema";
import { appUrl, testEnv } from "./environment";

const paths = ["/api/network/lines", "/api/network/stops/PB20"];

for (const accountState of ["inactive", "deleted", "roleless"] as const) {
  // This uses the stock browser fixture: request interception would disable its HTTP cache.
  test(`network handlers deny a session once its account becomes ${accountState}`, async ({ page, context }) => {
    const pool = new Pool({ connectionString: testEnv.DATABASE_URL });
    const db = drizzle(pool);
    const user = { userId: randomUUID(), sub: randomUUID(), email: `${randomUUID()}@example.test`, name: null, sv: 0 };

    try {
      await db.insert(users).values({ id: user.userId, cognitoSub: user.sub, email: user.email });
      const [viewer] = await db.select({ id: roles.id }).from(roles).where(eq(roles.name, "viewer"));
      await db.insert(userRoles).values({ userId: user.userId, roleId: viewer.id });
      const value = await encryptToken(user, testEnv.AUTH_SESSION_SECRET, SESSION_TTL_SECONDS);
      await context.addCookies([{ name: SESSION_COOKIE, value, url: appUrl, httpOnly: true }]);
      await page.goto("/api/health");

      const fetchNetworkData = () => page.evaluate(async (urls) => Promise.all(urls.map(async (url) => {
        const response = await fetch(url);
        return {
          status: response.status,
          body: await response.json(),
          cacheControl: response.headers.get("Cache-Control"),
        };
      })), paths);

      const [lines, stop] = await fetchNetworkData();
      expect(lines.status).toBe(200);
      expect(lines.body).toEqual(expect.arrayContaining([expect.objectContaining({ code: "101" })]));
      expect(stop.status).toBe(200);
      expect(stop.body).toMatchObject({ code: "PB20", name: "Parque Recoleta" });

      const missing = await context.request.get("/api/network/stops/unknown");
      expect(missing.status()).toBe(404);
      expect(await missing.json()).toEqual({ error: "not_found" });

      const where = eq(users.id, user.userId);
      if (accountState === "inactive") {
        await db.update(users).set({ isActive: false }).where(where);
      } else if (accountState === "deleted") {
        await db.delete(users).where(where);
      } else {
        await db.delete(userRoles).where(eq(userRoles.userId, user.userId));
      }

      // APIRequestContext requests go to the origin with the same cookie, independently of the browser cache.
      for (const path of paths) {
        const response = await context.request.get(path, { maxRedirects: 0 });
        expect(response.status()).toBe(307);
        expect(response.headers().location).toContain("/api/auth/login");
      }

      // Nothing cached by the browser answers in the server's place.
      const cached = await page.evaluate(async (urls) => Promise.all(urls.map(async (url) =>
        (await fetch(url, { redirect: "manual" })).type)), paths);
      expect(cached).toEqual(["opaqueredirect", "opaqueredirect"]);
      expect(lines.cacheControl).toContain("no-store");
      expect(stop.cacheControl).toContain("no-store");
    } finally {
      try {
        await db.delete(users).where(eq(users.id, user.userId));
      } finally {
        await pool.end();
      }
    }
  });
}

test("network CSV export requires the permission of its page, disables caching and records audit_logs", async ({ context }) => {
  const pool = new Pool({ connectionString: testEnv.DATABASE_URL });
  const db = drizzle(pool);
  const roleName = `routes_only_${randomUUID()}`;
  const user = { userId: randomUUID(), sub: randomUUID(), email: `${randomUUID()}@example.test`, name: null, sv: 0 };

  try {
    // 1. Unauthenticated request is redirected to login by the proxy (never returns CSV).
    const anon = await context.request.get("/api/network/export?dataset=routes&comuna=Recoleta", {
      maxRedirects: 0,
    });
    expect(anon.status()).toBe(307);
    expect(anon.headers().location).toContain("/api/auth/login");

    // 2. User with routes:view only (no network-routes:view) is forbidden (404) and not audited.
    const [routesOnlyRole] = await db
      .insert(roles)
      .values({ name: roleName, description: "Solo recorridos", permissions: [VIEW_PERMISSIONS.routes] })
      .returning();
    await db.insert(users).values({ id: user.userId, cognitoSub: user.sub, email: user.email });
    await db.insert(userRoles).values({ userId: user.userId, roleId: routesOnlyRole.id });
    const value = await encryptToken(user, testEnv.AUTH_SESSION_SECRET, SESSION_TTL_SECONDS);
    await context.addCookies([{ name: SESSION_COOKIE, value, url: appUrl, httpOnly: true }]);

    const forbidden = await context.request.get("/api/network/export?dataset=routes&comuna=Recoleta");
    expect(forbidden.status()).toBe(404);
    expect(forbidden.headers()["cache-control"]).toContain("no-store");
    const auditsBefore = await db.select().from(auditLogs).where(eq(auditLogs.userId, user.userId));
    expect(auditsBefore).toHaveLength(0);

    // 3. Granting network-routes:view allows the export, sets no-store, filters rows and logs in audit_logs.
    await db
      .update(roles)
      .set({ permissions: [VIEW_PERMISSIONS.networkRoutes] })
      .where(eq(roles.id, routesOnlyRole.id));

    const allowed = await context.request.get("/api/network/export?dataset=routes&comuna=Recoleta");
    expect(allowed.status()).toBe(200);
    expect(allowed.headers()["content-type"]).toContain("text/csv");
    expect(allowed.headers()["cache-control"]).toContain("no-store");
    const csv = await allowed.text();
    expect(csv).toContain('"101"');
    expect(csv).not.toContain('"105"');

    const auditsAfter = await db.select().from(auditLogs).where(eq(auditLogs.userId, user.userId));
    expect(auditsAfter).toHaveLength(1);
    expect(auditsAfter[0]).toMatchObject({
      action: "network.export_csv",
      entity: "network_export",
      entityId: "routes",
      metadata: expect.objectContaining({
        dataset: "routes",
        comuna: "Recoleta",
        rowCount: 1,
      }),
    });

    // 4. Deactivating the account sends the next export to sign in.
    await db.update(users).set({ isActive: false }).where(eq(users.id, user.userId));
    const revoked = await context.request.get("/api/network/export?dataset=routes&comuna=Recoleta", { maxRedirects: 0 });
    expect(revoked.status()).toBe(307);
    expect(revoked.headers().location).toContain("/api/auth/login");
  } finally {
    try {
      await db.delete(auditLogs).where(eq(auditLogs.userId, user.userId));
      await db.delete(users).where(eq(users.id, user.userId));
      await db.delete(roles).where(eq(roles.name, roleName));
    } finally {
      await pool.end();
    }
  }
});
