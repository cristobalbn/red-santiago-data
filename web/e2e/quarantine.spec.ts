import { awsUrl } from "./environment";
import { expect, test } from "./fixtures";

test.beforeEach(async ({ request }) => {
  await request.post(`${awsUrl}/reset-operator`);
});

test("revisar un caso y lanzar una carga desde los datos de prueba", async ({ page }) => {
  await page.goto("/quarantine");
  await expect(page.getByLabel("1 caso pendiente").first()).toBeAttached();
  await page.getByRole("link", { name: "Recorrido 101 con menos paraderos" }).click();
  await expect(page.getByText("2 → 1 paraderos")).toBeVisible();
  await expect(page.getByText("Segunda parada", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "Aprobar" })).toHaveCount(0);
  await page.getByLabel("Motivo de la decisión").fill("Validación de cuarentena");
  await page.getByRole("button", { name: "Rechazar" }).click();
  await expect(page.getByText("No hay casos pendientes.")).toBeVisible();
  await expect(page.getByText("Validación de cuarentena")).toBeVisible();

  await page.goto("/pipelines");
  await page.getByLabel("Códigos de recorridos").fill("101, B08");
  await page.getByLabel("Motivo de la carga").fill("Validación de la carga");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Solicitar carga" }).click();
  await expect(page.getByText("Carga solicitada.")).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "Validación de la carga" })).toBeVisible();
});
