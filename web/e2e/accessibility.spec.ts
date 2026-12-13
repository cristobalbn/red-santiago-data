import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { encryptToken } from "../src/server/auth/session-token";
import { auditLogs } from "../src/server/db/schema";
import { violations } from "./axe";
import { appUrl, testEnv } from "./environment";
import { expect, test } from "./fixtures";
import { testAdmin } from "./setup";

test.describe.configure({ mode: "parallel" });

const pages = [
  ["/", "Análisis de la red"],
  ["/overview", "Actividad de ingesta"],
  ["/pipelines", "Pipelines"],
  ["/sources", "Fuentes"],
  ["/monitoring", "Monitoreo"],
  ["/network", "Análisis de la red"],
  ["/network/compare", "Análisis de la red"],
  ["/network/stops", "Análisis de la red"],
  ["/network/routes", "Análisis de la red"],
  ["/network/operators", "Análisis de la red"],
  ["/network/times", "Análisis de la red"],
  ["/routes", "Recorridos"],
  ["/routes/101", /Recoleta/],
  ["/stops/PB20", /Parque Recoleta/],
  ["/catalog", "Catálogo"],
  ["/catalog/rsd_dev_gold/dim_route", "dim_route"],
  ["/quality", "Calidad"],
  ["/explorer", "Explorador"],
  ["/admin", "Administración"],
  ["/admin/security", "Segundo factor"],
  ["/no-existe", "Página no encontrada"],
] as const;

for (const [path, heading] of pages) {
  test(`${path} meets automated accessibility checks`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(path, { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    if (["/", "/network", "/routes/101", "/stops/PB20"].includes(path)) {
      await expect(page.getByRole("button", { name: "Acercar mapa" })).toBeVisible();
      await expect(page.getByText("Cargando mapa…")).toBeHidden();
    }
    expect(await violations(page)).toEqual([]);
  });
}

test("the open assistant meets automated accessibility checks", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/quality", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Abrir asistente" }).click();
  await expect(page.getByRole("dialog", { name: "Asistente" })).toBeVisible();
  expect(await violations(page)).toEqual([]);
});

// The enrollment cookie the callback sets after the second sign-in, so no Cognito call is needed.
test("/admin/security meets automated accessibility checks once identity is verified", async ({ context, page }) => {
  const value = await encryptToken(
    { accessToken: "fixture", userId: testAdmin.userId, sv: testAdmin.sv },
    testEnv.AUTH_SESSION_SECRET,
    300,
    "mfa",
  );
  await context.addCookies([{ name: "rsd_mfa", value, url: `${appUrl}/admin/security`, httpOnly: true, sameSite: "Lax" }]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/admin/security", { waitUntil: "networkidle" });
  await expect(page.getByRole("button", { name: "Generar clave" })).toBeVisible();
  expect(await violations(page)).toEqual([]);

  await page.getByRole("button", { name: "Generar clave" }).press("Enter");
  const code = page.getByLabel(/Escribe el código de 6 dígitos/);
  await code.fill("123456");
  // With the keyboard on the button, which is disabled while the request runs.
  await page.getByRole("button", { name: "Activar segundo factor" }).press("Enter");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("El código no coincide");
  await expect(code).toBeFocused();
  await expect(code).toHaveAccessibleDescription(/El código no coincide/);
  expect(await violations(page)).toEqual([]);
});

// Without this row the table only overflows when other specs happen to leave long ones.
test("/admin scrolls an overflowing audit table with the keyboard", async ({ page }) => {
  const pool = new Pool({ connectionString: testEnv.DATABASE_URL });
  const db = drizzle(pool);
  const action = `browser-tests.${"overflow".repeat(40)}`;
  try {
    await db.insert(auditLogs).values({ action, entity: "user" });
    await page.goto("/admin", { waitUntil: "networkidle" });
    await expect(page.getByRole("cell", { name: action })).toBeVisible();
    const table = page.getByRole("region", { name: "Tabla de auditoría" });
    // Reached by tabbing from the control before it, not by focusing it from the test.
    await page.getByRole("main").locator("a[href], button, input, select, summary").last().focus();
    await page.keyboard.press("Tab");
    await expect(table).toBeFocused();
    await expect(table).toHaveCSS("outline-style", "solid");
    expect(await table.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => table.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
    expect(await violations(page)).toEqual([]);
  } finally {
    await db.delete(auditLogs).where(eq(auditLogs.action, action));
    await pool.end();
  }
});

test("skips navigation with the keyboard and exposes the activity data as a table", async ({ page }) => {
  await page.goto("/overview");
  const skip = page.getByRole("link", { name: "Saltar al contenido" });
  await page.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  await expect(skip).toHaveCSS("outline-width", "2px");
  await page.keyboard.press("Enter");
  const main = page.getByRole("main");
  await expect(main).toBeFocused();
  await expect(page.getByRole("navigation", { name: "Navegación principal" })).toBeVisible();
  const data = main.getByRole("table", { name: "Datos del gráfico de actividad por barrido" });
  await expect(data.getByRole("columnheader", { name: "Cambios" })).toHaveCount(1);
  await expect(data.getByRole("columnheader", { name: "Errores" })).toHaveCount(1);
  await expect(data.getByRole("cell", { name: "2", exact: true })).toHaveCount(1);
});

test("opens the mobile navigation with the keyboard and restores focus on Escape", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page).toHaveURL("/network");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const trigger = page.getByRole("button", { name: "Abrir o fijar el menú de navegación" });
  await expect(trigger).toHaveAttribute("aria-haspopup", "dialog");
  await trigger.press("Enter");
  const menu = page.getByRole("dialog", { name: "Menú de navegación" });
  await expect(menu.getByRole("link", { name: "Análisis de la red" })).toHaveAttribute("aria-current", "page");
  const close = menu.getByRole("button", { name: "Cerrar menú" });
  await expect(close).toBeVisible();
  await expect.poll(() => menu.evaluate((element) => element.contains(document.activeElement))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();
  await trigger.press("Enter");
  await expect(menu).toBeVisible();
  await expect(menu).toHaveCSS("opacity", "1");
  expect(await violations(page)).toEqual([]);
});

test("keeps stop controls and transfer links independently reachable by keyboard", async ({ page }) => {
  await page.goto("/routes/101");
  await expect(page.getByText("Cargando mapa…")).toBeHidden();
  const stop = page.getByRole("button", { name: /Plaza de Maipú/ });
  await stop.press("Enter");
  await expect(stop).toBeFocused();
  await expect(stop).toHaveAttribute("aria-current", "true");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Ficha de Plaza de Maipú" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Combinación con recorrido 102" })).toBeFocused();
  const slider = page.getByRole("slider", { name: "Posición en el recorrido" });
  await slider.press("End");
  await expect(slider).toHaveValue("1000");
  await expect(slider).toHaveAttribute("aria-valuetext", /km de .* km/);
});
