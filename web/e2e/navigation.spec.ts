import { expect, test } from "./fixtures";

const cases = [
  { role: "admin", explorer: true, admin: true },
  { role: "analyst", explorer: true, admin: false },
  { role: "viewer", explorer: false, admin: false },
] as const;

for (const { role, explorer, admin } of cases) {
  test.describe(`navigation for ${role}`, () => {
    test.use({ userRole: role });

    test("shows links according to permissions", async ({ page }) => {
      await page.goto("/monitoring");
      const nav = page.getByRole("navigation", { name: "Navegación principal" });
      await expect(nav.getByRole("link", { name: "Monitoreo" })).toHaveAttribute("aria-current", "page");
      await expect(nav.getByRole("link", { name: "Explorador" })).toHaveCount(Number(explorer));
      await expect(nav.getByRole("link", { name: "Administración" })).toHaveCount(Number(admin));
      await expect(nav.getByText("Sistema", { exact: true })).toHaveCount(Number(admin));
    });
  });
}

test.describe("direct access for a viewer", () => {
  test.use({ userRole: "viewer" });

  test("still enforces the server checks", async ({ page }) => {
    await page.goto("/admin");
    await expect(page.getByText("Sin acceso", { exact: true })).toBeVisible();
    await expect(page.getByRole("banner").getByText("Administración")).toHaveCount(0);

    await page.goto("/explorer");
    await expect(page.getByText("Necesitas permiso para consultar datos.")).toBeVisible();
    await expect(page.locator("#sql")).toHaveCount(0);
    await expect(page.getByRole("banner").getByText("Explorador")).toHaveCount(0);
  });
});
