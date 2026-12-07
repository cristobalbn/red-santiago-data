import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { encryptToken, SESSION_COOKIE, SESSION_TTL_SECONDS } from "../src/server/auth/session-token";
import { roles, userRoles, users } from "../src/server/db/schema";
import { appUrl, testEnv } from "./environment";

const cases = [
  { path: "/catalog", data: "catalog_fixture_dataset_description" },
  { path: "/catalog/rsd_dev_gold/dim_route", data: "s3://browser-fixtures/gold/dim_route/" },
  { path: "/quality", data: "quality_fixture_private_rule" },
];

for (const state of ["inactive", "deleted", "roleless"] as const) {
  test(`catalog and quality streams reject a valid cookie once the account is ${state}`, async ({ context }) => {
    const pool = new Pool({ connectionString: testEnv.DATABASE_URL });
    const db = drizzle(pool);
    const account = { userId: randomUUID(), sub: randomUUID(), email: `${randomUUID()}@example.test`, name: null, sv: 0 };
    const accountId = eq(users.id, account.userId);

    try {
      await db.insert(users).values({ id: account.userId, cognitoSub: account.sub, email: account.email });
      const [viewer] = await db.select({ id: roles.id }).from(roles).where(eq(roles.name, "viewer"));
      await db.insert(userRoles).values({ userId: account.userId, roleId: viewer.id });
      const value = await encryptToken(account, testEnv.AUTH_SESSION_SECRET, SESSION_TTL_SECONDS);
      await context.addCookies([{ name: SESSION_COOKIE, value, url: appUrl, httpOnly: true }]);

      // Exercise both document requests and direct RSC requests used during navigation.
      const responses = (rsc: boolean) => Promise.all(cases.map(async ({ path, data }) => {
        const options = {
          headers: rsc ? { RSC: "1" } : undefined,
          maxRedirects: 0,
        };
        let response = await context.request.get(path, options);
        const location = response.headers().location;
        if (rsc && location) {
          const url = new URL(location, appUrl);
          if (url.origin === appUrl && url.pathname === path && url.searchParams.has("_rsc")) {
            response = await context.request.get(url.href, options);
          }
        }
        return { path, data, response, body: await response.text() };
      }));

      for (const rsc of [false, true]) {
        for (const { path, data, response, body } of await responses(rsc)) {
          expect(response.status(), path).toBe(200);
          expect(response.headers()["content-type"], path).toContain(rsc ? "text/x-component" : "text/html");
          expect(body.includes(data), `${path} should include ${data}`).toBe(true);
        }
      }

      if (state === "inactive") {
        await db.update(users).set({ isActive: false }).where(accountId);
      } else if (state === "deleted") {
        await db.delete(users).where(accountId);
      } else {
        await db.delete(userRoles).where(eq(userRoles.userId, account.userId));
      }

      for (const rsc of [false, true]) {
        for (const { path, data, response, body } of await responses(rsc)) {
          expect(body.includes(data), `${path} should withhold ${data}`).toBe(false);
          expect(body.includes(account.email), `${path} should withhold user details`).toBe(false);
          // A redirect after streaming has started is encoded in the body instead of the status or Location.
          const redirect = response.headers().location ?? body;
          expect(redirect.includes("/api/auth/login"), `${path} should redirect to login`).toBe(true);
        }
      }
    } finally {
      try {
        await db.delete(users).where(accountId);
      } finally {
        await pool.end();
      }
    }
  });
}
