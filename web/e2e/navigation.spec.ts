import { expect, test } from "./fixtures";

const cases = [
  { role: "admin", explorer: true, admin: true },
  { role: "analyst", explorer: true, admin: false },
  { role: "viewer", explorer: false, admin: false },
] as const;

for (const { role, explorer, admin } of cases) {
  test.describe(`navigation for ${role}`, () => {
    test.use({ userRole: role });

    test("opens the transport dashboard and groups links according to permissions", async ({ page }) => {
      await page.goto("/");
      await expect(page).toHaveURL("/network");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Análisis de la red");
      const stats = page.getByLabel("La red en cifras");
      const routes = stats.getByText("Recorridos vigentes", { exact: true }).locator("..");
      await expect(routes.getByText("5", { exact: true })).toBeVisible();
      const nav = page.getByRole("navigation", { name: "Navegación principal" });
      const transport = nav.getByRole("group", { name: "Transporte" });
      const data = nav.getByRole("group", { name: "Datos" });
      const operations = nav.getByRole("group", { name: "Operación" });
      const administration = nav.getByRole("group", { name: "Administración" });
      await expect(nav.getByRole("link").first()).toHaveAttribute("href", "/network");
      await expect(transport.getByRole("link", { name: "Análisis de la red" })).toHaveAttribute("aria-current", "page");
      await expect(transport.getByRole("link", { name: "Recorridos" })).toHaveAttribute("href", "/routes");
      await expect(data.getByRole("link", { name: "Explorador" })).toHaveCount(Number(explorer));
      await expect(operations.getByRole("link")).toHaveText(["Actividad de ingesta", "Pipelines", "Fuentes", "Monitoreo", "Calidad"]);
      await expect(administration).toHaveCount(Number(admin));
      await expect(administration.getByRole("link", { name: "Usuarios y auditoría" })).toHaveCount(Number(admin));
    });
  });
}

test.describe("direct access for a viewer", () => {
  test.use({ userRole: "viewer" });

  test("still enforces the server checks", async ({ page }) => {
    await page.goto("/admin");
    await expect(page.getByText("Sin acceso", { exact: true })).toBeVisible();
    await expect(page.getByRole("banner").getByText("Usuarios y auditoría")).toHaveCount(0);

    await page.goto("/explorer");
    await expect(page.getByText("Necesitas permiso para consultar datos.")).toBeVisible();
    await expect(page.locator("#sql")).toHaveCount(0);
    await expect(page.getByRole("banner").getByText("Explorador")).toHaveCount(0);
  });
});
