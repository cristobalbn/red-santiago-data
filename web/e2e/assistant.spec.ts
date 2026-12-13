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

test("continues from the last question until you start over", async ({ page }) => {
  await page.goto("/quality");
  await page.getByRole("button", { name: "Abrir asistente" }).click();
  const panel = page.getByRole("dialog", { name: "Asistente" });
  const input = panel.getByLabel("Tu pregunta");
  const ask = async (question: string) => {
    await input.fill(question);
    const request = page.waitForRequest("**/api/assistant");
    await panel.getByRole("button", { name: "Preguntar" }).click();
    const body = (await request).postDataJSON() as Record<string, unknown>;
    await expect(panel.getByRole("button", { name: "Preguntar" })).toBeEnabled();
    return body;
  };

  expect(Object.keys(await ask("¿Cómo está la calidad?")).sort()).toEqual(["question", "requestId"]);
  await expect(panel.getByText("La siguiente pregunta continúa desde: «¿Cómo está la calidad?»")).toBeVisible();

  const followUp = await ask("¿y ahora?");
  expect(Object.keys(followUp).sort()).toEqual(["previous", "question", "requestId"]);
  expect(followUp.previous).toEqual(["¿Cómo está la calidad?"]);
  await expect(panel.getByRole("article")).toContainText("Sigo desde la pregunta anterior.");
  expect((await ask("¿y antes?")).previous).toEqual(["¿Cómo está la calidad?", "¿y ahora?"]);
  await ask("¿y después?");
  expect((await ask("¿y hoy?")).previous).toEqual(["¿y ahora?", "¿y antes?", "¿y después?"]);

  await panel.getByRole("button", { name: "Empezar de nuevo" }).click();
  await expect(panel.getByRole("article")).toHaveCount(0);
  await expect(input).toBeFocused();
  expect(await ask("¿Cómo está la calidad?")).not.toHaveProperty("previous");
  await expect(panel.getByRole("article")).toContainText("Hay reglas de calidad evaluadas.");
});

test.describe("without the permission", () => {
  test.use({ userRole: "viewer" });

  test("shows no bubble", async ({ page }) => {
    await page.goto("/quality", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { level: 1, name: "Calidad" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Abrir asistente" })).toHaveCount(0);
  });
});
