import { test as publicTest } from "@playwright/test";

import { expect, test } from "./fixtures";

publicTest("unauthenticated pages redirect through the login proxy", async ({ request }) => {
  const response = await request.get("/routes?test=1", { maxRedirects: 0 });
  expect(response.status()).toBe(307);
  const login = new URL(response.headers().location, response.url());
  expect(login.pathname).toBe("/api/auth/login");
  expect(login.searchParams.get("returnTo")).toBe("/routes?test=1");
});

test("filters the activity chart, honors reduced motion and navigates from the sidebar", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/overview");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Actividad de ingesta");
  await expect(page.locator(".page-enter")).toHaveCSS("animation-name", "none");
  const changes = page.getByRole("button", { name: "Cambios", exact: true });
  await changes.click();
  await expect(changes).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("img", { name: /^Cambios / })).toBeVisible();

  const sidebar = page.locator('[data-slot="sidebar-container"]');
  const trigger = page.getByRole("button", { name: "Abrir o fijar el menú de navegación" });
  await trigger.click();
  await expect(sidebar).toBeVisible();
  const monitoring = sidebar.getByRole("link", { name: "Monitoreo" });
  await monitoring.click();
  await expect(page).toHaveURL("/monitoring");
  await expect(monitoring).toHaveAttribute("aria-current", "page");
});

test("executes an example query and opens the catalog schema", async ({ page }) => {
  await page.goto("/explorer");
  const example = page.getByRole("button", { name: "Recorridos por empresa operadora" });
  await example.click();
  await expect(example).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#sql")).toHaveValue(/select/i);
  await page.getByRole("button", { name: "Ejecutar" }).click();
  await expect(page.getByRole("cell", { name: "Redbus Urbano" })).toBeVisible();

  await page.goto("/catalog");
  await page.locator('a[href="/catalog/rsd_dev_gold/dim_route"]').click();
  await expect(page.getByRole("heading", { name: "Esquema" })).toBeVisible();
  await expect(page.getByText("route_code", { exact: true })).toBeVisible();
});

test("navigates from the mobile menu and retains the theme", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/pipelines");
  await page.getByRole("button", { name: "Cambiar entre tema claro y oscuro" }).click();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  await page.getByRole("button", { name: "Abrir o fijar el menú de navegación" }).click();
  const menu = page.getByRole("dialog");
  await menu.getByRole("link", { name: "Calidad" }).click();
  await expect(page).toHaveURL("/quality");
  await expect(page.getByRole("heading", { name: "Calidad" })).toBeVisible();
  await expect(menu).toBeHidden();
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
});

test("shows the source's own runs and does not assume missing route detail", async ({ page }) => {
  await page.goto("/sources");
  const source = page.getByRole("region", { name: "Red Movilidad (red.cl)" });
  await expect(source.getByRole("table").getByText("Exitosa")).toBeVisible();
  // The fixture run reports no failedRoutes, so "no problems" cannot be claimed.
  await expect(source.getByText("Estado desconocido: la última ingesta no informa el detalle por recorrido.")).toBeVisible();
});
