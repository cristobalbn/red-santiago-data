import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { VIEW_PERMISSIONS } from "../src/server/auth/permissions";
import { encryptToken, SESSION_COOKIE, SESSION_TTL_SECONDS } from "../src/server/auth/session-token";
import { roles, userRoles, users } from "../src/server/db/schema";
import { appUrl, testEnv } from "./environment";

async function getStream(
  context: import("@playwright/test").BrowserContext,
  path: string,
  rsc: boolean,
) {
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
  return { response, body: await response.text() };
}

test("scopes menu, home redirect, HTML/RSC streams and APIs to granted view permissions, and revokes live", async ({
  context,
  page,
}) => {
  const pool = new Pool({ connectionString: testEnv.DATABASE_URL });
  const db = drizzle(pool);
  const roleName = `scoped_${randomUUID()}`;
  const account = {
    userId: randomUUID(),
    sub: randomUUID(),
    email: `${randomUUID()}@example.test`,
    name: "Rol acotado",
    sv: 0,
  };

  try {
    const [scopedRole] = await db
      .insert(roles)
      .values({
        name: roleName,
        description: "Solo recorridos y catálogo",
        permissions: [VIEW_PERMISSIONS.routes, VIEW_PERMISSIONS.catalog],
      })
      .returning();
    await db.insert(users).values({
      id: account.userId,
      cognitoSub: account.sub,
      email: account.email,
      displayName: account.name,
    });
    await db.insert(userRoles).values({ userId: account.userId, roleId: scopedRole.id });

    const value = await encryptToken(account, testEnv.AUTH_SESSION_SECRET, SESSION_TTL_SECONDS);
    await context.addCookies([{ name: SESSION_COOKIE, value, url: appUrl, httpOnly: true, sameSite: "Lax" }]);

    // Root redirects to the first granted section instead of /network.
    await page.goto("/");
    await expect(page).toHaveURL("/routes");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Recorridos");
    await expect(page.getByText("5 de 5 recorridos")).toBeVisible();

    const nav = page.getByRole("navigation", { name: "Navegación principal" });
    await expect(nav.getByRole("link")).toHaveText(["Recorridos", "Catálogo"]);

    // Shared stop endpoints work with routes:view, and the stop page returns to /routes when network:view is absent.
    const stopApi = await context.request.get("/api/network/stops/PB20");
    expect(stopApi.status()).toBe(200);
    expect(await stopApi.json()).toMatchObject({ code: "PB20", name: "Parque Recoleta" });

    await page.goto("/stops/PB20");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Parque Recoleta");
    await expect(page.getByRole("main").getByRole("link", { name: "Recorridos" })).toHaveAttribute("href", "/routes");

    // Network-wide lines API is forbidden without network:view.
    const linesForbidden = await context.request.get("/api/network/lines");
    expect(linesForbidden.status()).toBe(403);
    expect(await linesForbidden.json()).toEqual({ error: "forbidden" });
    expect(linesForbidden.headers()["cache-control"]).toContain("no-store");

    // Direct HTML and RSC requests to ungranted views withhold data on the server.
    const deniedViews = [
      { path: "/network", secret: "2026-11-22T07:35:00.000Z" },
      { path: "/network/stops", secret: "Parque Recoleta" },
      { path: "/overview", secret: "2026-11-22T07:21:00.000Z" },
      { path: "/pipelines", secret: "Barrido diario de recorridos" },
      { path: "/sources", secret: "Red Movilidad (red.cl)" },
      { path: "/monitoring", secret: "Mensajes en DLQ" },
      { path: "/quality", secret: "quality_fixture_private_rule" },
    ];
    for (const rsc of [false, true]) {
      for (const { path, secret } of deniedViews) {
        const { body } = await getStream(context, path, rsc);
        expect(body.includes(secret), `${path} (rsc=${rsc}) must withhold ${secret}`).toBe(false);
        expect(body.includes("NEXT_HTTP_ERROR_FALLBACK;404"), `${path} (rsc=${rsc}) must signal 404`).toBe(true);
      }
    }

    // Granted catalog view succeeds in both HTML and RSC.
    for (const rsc of [false, true]) {
      const { response, body } = await getStream(context, "/catalog", rsc);
      expect(response.status()).toBe(200);
      expect(body.includes("catalog_fixture_dataset_description")).toBe(true);
    }

    // Revoking catalog:view and routes:view on the active session takes effect immediately without re-login.
    await db
      .update(roles)
      .set({ permissions: [] })
      .where(eq(roles.id, scopedRole.id));

    const stopRevoked = await context.request.get("/api/network/stops/PB20");
    expect(stopRevoked.status()).toBe(403);
    expect(await stopRevoked.json()).toEqual({ error: "forbidden" });

    for (const rsc of [false, true]) {
      const { body } = await getStream(context, "/catalog", rsc);
      expect(body.includes("catalog_fixture_dataset_description")).toBe(false);
      expect(body.includes("NEXT_HTTP_ERROR_FALLBACK;404")).toBe(true);
    }

    await page.goto("/");
    await expect(page.getByText("Sin secciones disponibles")).toBeVisible();
    await expect(nav.getByRole("link")).toHaveCount(0);
  } finally {
    try {
      await db.delete(users).where(eq(users.id, account.userId));
      await db.delete(roles).where(eq(roles.name, roleName));
    } finally {
      await pool.end();
    }
  }
});
