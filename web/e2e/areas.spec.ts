import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { encryptToken, SESSION_COOKIE, SESSION_TTL_SECONDS } from "../src/server/auth/session-token";
import { auditLogs, roles, userRoles, users } from "../src/server/db/schema";
import { appUrl, testEnv } from "./environment";
import { testAdmin } from "./setup";

test("el administrador crea un área y el servidor la limita a sus páginas", async ({ browser, context, page }) => {
  test.setTimeout(60_000);
  const pool = new Pool({ connectionString: testEnv.DATABASE_URL });
  const db = drizzle(pool);
  const suffix = randomUUID().slice(0, 8);
  const name = `Operaciones ${suffix}`;
  const account = { userId: randomUUID(), sub: randomUUID(), email: `area-${suffix}@example.test`, name: null, sv: 0 };
  const member = await browser.newContext({ baseURL: appUrl });
  const signIn = async (target: typeof context, user: typeof account | typeof testAdmin) => {
    const value = await encryptToken(user, testEnv.AUTH_SESSION_SECRET, SESSION_TTL_SECONDS);
    await target.addCookies([{ name: SESSION_COOKIE, value, url: appUrl, httpOnly: true, sameSite: "Lax" }]);
  };

  try {
    await db.insert(users).values({ id: account.userId, cognitoSub: account.sub, email: account.email });
    await signIn(context, testAdmin);
    await signIn(member, account);

    // Create the area: every box starts empty and the Explorer carries a warning.
    await page.goto("/admin");
    const creation = page.getByRole("form", { name: "Crear área" });
    await expect(creation.getByRole("checkbox")).toHaveCount(14);
    await expect(creation.getByRole("checkbox", { checked: true })).toHaveCount(0);
    await expect(creation.getByText("permite consultar todos los datos", { exact: false })).toBeVisible();
    await creation.getByLabel("Nombre del área").fill(name);
    await creation.getByLabel("Análisis de la red · Comparar").check();
    await creation.getByLabel("Catálogo").check();
    await creation.getByRole("button", { name: "Crear área" }).click();
    await expect(page.getByRole("form", { name: `Área ${name}` })).toBeVisible();

    await page.getByLabel(`Rol de ${account.email}`).selectOption({ label: name });
    await expect(page.getByRole("button", { name: `Eliminar área ${name}` })).toBeDisabled();

    // Menu and landing page follow the area.
    const memberPage = await member.newPage();
    await memberPage.goto("/");
    await expect(memberPage).toHaveURL("/network/compare");
    const nav = memberPage.getByRole("navigation", { name: "Navegación principal" });
    await expect(nav.getByRole("link")).toHaveText(["Análisis de la red", "Catálogo"]);
    await expect(memberPage.getByRole("navigation", { name: "Secciones del análisis" }).getByRole("link")).toHaveText(["Comparar"]);

    // Direct URL: pages outside the area withhold their data.
    const denied = [
      "/network", "/network/stops", "/network/routes", "/network/operators", "/network/times",
      "/routes", "/routes/101", "/stops/PB20", "/overview", "/pipelines", "/sources", "/monitoring", "/quality",
    ];
    for (const path of denied) {
      const response = await member.request.get(path);
      const body = await response.text();
      expect(response.status(), `${path} must be a 404`).toBe(404);
      expect(body.includes("Parque Recoleta"), `${path} must withhold data`).toBe(false);
    }
    for (const path of ["/explorer", "/admin"]) {
      await memberPage.goto(path);
      await expect(memberPage.getByRole("heading", { level: 1 })).toHaveText("Página no encontrada");
    }

    // API and export.
    expect((await member.request.get("/api/network/lines")).status()).toBe(404);
    expect((await member.request.get("/api/network/stops/PB20")).status()).toBe(404);
    for (const dataset of ["overview", "routes", "finder", "stops", "operators"]) {
      const response = await member.request.get(`/api/network/export?dataset=${dataset}`);
      expect(response.status(), dataset).toBe(404);
    }
    expect((await member.request.get("/api/network/export?dataset=compare")).status()).toBe(200);

    // Editing the area applies to the member's next request.
    const edit = page.getByRole("form", { name: `Área ${name}` });
    await edit.getByLabel("Análisis de la red · Comparar").uncheck();
    await edit.getByLabel("Recorridos", { exact: true }).check();
    await edit.getByRole("button", { name: "Guardar área" }).click();
    await expect(edit.getByRole("status")).toHaveText("Área actualizada.");
    expect((await member.request.get("/api/network/export?dataset=compare")).status()).toBe(404);
    expect((await member.request.get("/api/network/export?dataset=finder")).status()).toBe(200);

    // Free it and delete it.
    await page.getByLabel(`Rol de ${account.email}`).selectOption("viewer");
    const remove = page.getByRole("button", { name: `Eliminar área ${name}` });
    await expect(remove).toBeEnabled();
    await remove.click();
    await expect(page.getByRole("form", { name: `Área ${name}` })).toHaveCount(0);
  } finally {
    try {
      await member.close();
      const touched = await db.select({ id: auditLogs.id, metadata: auditLogs.metadata }).from(auditLogs)
        .where(eq(auditLogs.userId, account.userId));
      if (touched.length) await db.delete(auditLogs).where(inArray(auditLogs.id, touched.map((row) => row.id)));
      await db.delete(userRoles).where(eq(userRoles.userId, account.userId));
      await db.delete(users).where(eq(users.id, account.userId));
      await db.delete(roles).where(eq(roles.name, name));
    } finally {
      await pool.end();
    }
  }
});
