import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { encryptToken, SESSION_COOKIE, SESSION_TTL_SECONDS } from "../src/server/auth/session-token";
import { roles, userRoles, users } from "../src/server/db/schema";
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
        const response = await context.request.get(path);
        expect(response.status()).toBe(401);
        expect(await response.json()).toEqual({ error: "unauthorized" });
        expect(response.headers()["cache-control"]).toContain("no-store");
      }

      expect((await fetchNetworkData()).map(({ status }) => status)).toEqual([401, 401]);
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
