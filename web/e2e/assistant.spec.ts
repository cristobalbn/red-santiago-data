import { expect, test } from "./fixtures";

test("answers with the source of its data, as plain text", async ({ page }) => {
  await page.goto("/assistant");
  await page.getByLabel("Tu pregunta").fill("¿Cómo está la calidad de los datos?");
  await page.getByRole("button", { name: "Preguntar" }).click();
  const answer = page.getByRole("article");
  await expect(answer).toContainText("Hay reglas de calidad evaluadas. <img src=x>");
  await expect(answer.locator("img")).toHaveCount(0);
  await expect(answer.getByRole("link", { name: "Fuente: Calidad" })).toHaveAttribute("href", "/quality");
});
