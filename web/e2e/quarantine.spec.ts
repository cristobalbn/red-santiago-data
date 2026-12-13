import { violations } from "./axe";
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

test("la cola y el detalle de un caso cumplen las comprobaciones automáticas de accesibilidad", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/quarantine", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { level: 1, name: "Revisión" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Recorrido 101 con menos paraderos" })).toBeVisible();
  expect(await violations(page)).toEqual([]);

  await page.getByRole("link", { name: "Recorrido 101 con menos paraderos" }).click();
  await expect(page.getByLabel("Motivo de la decisión")).toBeVisible();
  await expect(page.getByRole("button", { name: "Acercar mapa" })).toBeVisible();
  await expect(page.getByText("Cargando mapa…")).toBeHidden();
  expect(await violations(page)).toEqual([]);
});

test("un rechazo del servidor devuelve el foco al motivo y lo describe", async ({ page }) => {
  await page.goto("/quarantine?caso=route-101");
  const reason = page.getByLabel("Motivo de la decisión");
  // Passes the browser's own length check and fails the server's, which trims.
  await reason.fill("       ");
  // With the keyboard on the button, which is disabled while the request runs.
  await page.getByRole("button", { name: "Rechazar" }).press("Enter");
  const error = page.getByRole("main").getByRole("alert");
  await expect(error).toContainText("indica un motivo");
  await expect(reason).toBeFocused();
  await expect(reason).toHaveValue("       ");
  await expect(reason).toHaveAccessibleDescription(/indica un motivo/);

  // A second identical error moves the focus back again.
  await page.getByRole("button", { name: "Rechazar" }).press("Enter");
  await expect(reason).toBeFocused();
});
