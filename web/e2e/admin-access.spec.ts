import { expect, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { encryptToken, SESSION_COOKIE, SESSION_TTL_SECONDS } from "../src/server/auth/session-token";
import { invitations, roles } from "../src/server/db/schema";
import { appUrl, testEnv } from "./environment";
import { testAdmin } from "./setup";

test("administra las vistas de un rol y descarta una invitación sin confirmar", async ({ context, page }) => {
  const pool = new Pool({ connectionString: testEnv.DATABASE_URL });
  const db = drizzle(pool);
  const email = "sin-confirmar@example.test";
  const [viewer] = await db.select().from(roles).where(eq(roles.name, "viewer"));
  try {
    await db.insert(invitations).values({ email, roleId: viewer.id, problem: "no_confirmation" });
    const value = await encryptToken(testAdmin, testEnv.AUTH_SESSION_SECRET, SESSION_TTL_SECONDS);
    await context.addCookies([{ name: SESSION_COOKIE, value, url: appUrl, httpOnly: true, sameSite: "Lax" }]);
    await page.goto("/admin");

    await expect(page.getByText("Cognito no confirmó si creó la cuenta.", { exact: false })).toBeVisible();
    await page.getByRole("button", { name: `Descartar invitación de ${email}` }).click();
    await expect(page.getByRole("button", { name: `Descartar invitación de ${email}` })).toHaveCount(0);

    await expect(page.getByRole("form", { name: "Vistas del rol admin" })).toHaveCount(0);
    // Other specs use the viewer role in parallel: save without changing what it can see.
    const form = page.getByRole("form", { name: "Vistas del rol viewer" });
    await expect(form.getByRole("checkbox")).toHaveCount(13);
    await form.getByRole("button", { name: "Guardar viewer" }).click();
    await expect(form.getByRole("status")).toHaveText("Sin cambios.");
  } finally {
    try {
      await db.delete(invitations).where(eq(invitations.email, email));
    } finally {
      await pool.end();
    }
  }
});
