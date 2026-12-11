import { expect, test } from "./fixtures";

// The fixtures publish a 2026-11-22 sweep without Glue runs, so Silver cannot be claimed.
test("shows each pipeline phase with only what can be proven", async ({ page }) => {
  await page.goto("/pipelines");
  await expect(page.getByRole("listitem", { name: "Silver" }).getByText("Desconocido")).toBeVisible();
  for (const phase of ["Ingesta", "Gold", "Publicación"]) {
    await expect(page.getByRole("listitem", { name: phase })).toBeVisible();
  }
  const diagnosis = page.locator("details").first();
  await diagnosis.locator("summary").click();
  await expect(diagnosis).toContainText("Sin ejecución asociada");
});

test("separates application, dependencies and data freshness", async ({ page }) => {
  await page.goto("/monitoring");
  for (const heading of ["Disponibilidad de la aplicación", "Salud de dependencias", "Frescura de datos", "Alarmas"]) {
    await expect(page.getByRole("heading", { name: heading })).toBeVisible();
  }
  await expect(page.getByRole("listitem", { name: "Glue" }).getByText("Responde")).toBeVisible();
  const alarm = page.getByRole("row", { name: /rsd-dev-routes-dlq-not-empty/ });
  await expect(alarm.getByText("ALARM", { exact: true })).toBeVisible();
  await expect(alarm.getByText("La cola de mensajes fallidos supera el umbral.")).toBeVisible();
  await expect(alarm.locator("time")).toHaveAttribute("datetime", "2026-11-22T07:30:00.000Z");
});

test("shows lineage and quality of a catalog table", async ({ page }) => {
  await page.goto("/catalog/rsd_dev_gold/dim_route");
  await expect(page.getByRole("heading", { name: "Linaje" })).toBeVisible();
  await expect(page.getByText("staging.stg_route_versions")).toBeVisible();
  await expect(page.getByRole("link", { name: "gold.agg_stops_by_comuna" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Calidad" })).toBeVisible();
});
