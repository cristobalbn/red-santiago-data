import { expect, test } from "@playwright/test";

import { encryptToken, SESSION_COOKIE, SESSION_TTL_SECONDS } from "../src/server/auth/session-token";
import { appUrl, testEnv } from "./environment";
import { testAccounts, testAdmin } from "./setup";

for (const account of [testAdmin, ...testAccounts.slice(0, 2)]) {
  test(`${account.email}: acceso a explorador y administración`, async ({ context, page }) => {
    const value = await encryptToken(account, testEnv.AUTH_SESSION_SECRET, SESSION_TTL_SECONDS);
    await context.addCookies([{ name: SESSION_COOKIE, value, url: appUrl, httpOnly: true, sameSite: "Lax" }]);
    await page.goto("/explorer");
    if (account.email === "viewer@example.test") {
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Página no encontrada");
      await expect(page.locator("#sql")).toHaveCount(0);
    } else {
      await expect(page.locator("#sql")).toBeVisible();
    }
    await page.goto("/admin");
    if (account.email === testAdmin.email) {
      await expect(page.getByText("Invitar usuario", { exact: true }).first()).toBeVisible();
    } else {
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Página no encontrada");
    }
  });
}

test("una sesión de un usuario inactivo no permite abrir el explorador", async ({ context, page }) => {
  const value = await encryptToken(testAccounts[2], testEnv.AUTH_SESSION_SECRET, SESSION_TTL_SECONDS);
  await context.addCookies([{ name: SESSION_COOKIE, value, url: appUrl, httpOnly: true, sameSite: "Lax" }]);
  await page.goto("/explorer");
  await expect(page).toHaveURL(/\/api\/auth\/login/);
  await expect(page.locator("#sql")).toHaveCount(0);
});
