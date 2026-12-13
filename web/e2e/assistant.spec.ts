import { expect, test } from "./fixtures";

test("answers from any page, as plain text, and keeps the answer while you move", async ({ page }) => {
  await page.goto("/pipelines");
  const bubble = page.getByRole("button", { name: "Abrir asistente" });
  await bubble.click();
  await page.getByLabel("Tu pregunta").fill("¿Cómo está la calidad de los datos?");
  await page.getByRole("button", { name: "Preguntar" }).click();
  const panel = page.getByRole("dialog", { name: "Asistente" });
  const answer = panel.getByRole("article");
  await expect(answer).toContainText("Hay reglas de calidad evaluadas. <img src=x>");
  await expect(answer.locator("img")).toHaveCount(0);

  await answer.getByRole("link", { name: "Fuente: Calidad" }).click();
  await expect(page).toHaveURL("/quality");
  await expect(panel).toBeHidden();
  await bubble.click();
  await expect(answer).toContainText("Hay reglas de calidad evaluadas.");

  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(bubble).toBeFocused();
});

test.describe("without the permission", () => {
  test.use({ userRole: "viewer" });

  test("shows no bubble", async ({ page }) => {
    await page.goto("/quality", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { level: 1, name: "Calidad" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Abrir asistente" })).toHaveCount(0);
  });
});
