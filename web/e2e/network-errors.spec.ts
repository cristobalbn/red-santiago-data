import type { Locator, Page, Route } from "@playwright/test";

import { expect, test } from "./fixtures";
import { changedPixels, settledScreenshot } from "./map-helpers";

const LINES = "**/api/network/lines";
const STOP = "**/api/network/stops/PA10";

const failures: [string, (route: Route) => Promise<void>][] = [
  ["a 500", (route) => route.fulfill({ status: 500, body: "boom" })],
  ["a network error", (route) => route.abort("internetdisconnected")],
  ["invalid JSON", (route) => route.fulfill({ status: 200, contentType: "application/json", body: "<html>" })],
];

const modeButton = (page: Page, name: string) =>
  page.getByRole("group", { name: "Vista del mapa" }).getByRole("button", { name });

// The legend and toolbar sit over the canvas and change with the view: leave them out of the comparisons.
// The assistant bubble floats over whatever part of the map is under the corner.
const mapOnly = { style: ':has(> [aria-label="Mapa de paraderos de la red"]) ~ div, #assistant-panel ~ button { visibility: hidden !important; }' };
const drawing = (canvas: Locator) => settledScreenshot(canvas, mapOnly);

/** Opens the network map showing the stops, without the opening animation. */
async function openStops(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/network");
  await expect(page.getByText("Cargando mapa…")).toBeHidden();
  await modeButton(page, "Paraderos").click();
  return page.locator(".maplibregl-canvas");
}

/** Clicks the dot of stop PA10: its offset from the initial center (Santiago, zoom 10). */
async function clickStop(page: Page) {
  const canvas = page.locator(".maplibregl-canvas");
  const box = (await canvas.boundingBox())!;
  const position = { x: box.width / 2 - 156, y: box.height / 2 + 105 };
  // The dots are drawn after the map reports it has loaded; an earlier click hits nothing.
  await expect(async () => {
    await canvas.hover({ position: { x: position.x + 40, y: position.y } });
    await canvas.hover({ position });
    await expect(canvas).toHaveCSS("cursor", "pointer", { timeout: 500 });
  }).toPass();
  await canvas.click({ position });
}

for (const [name, fail] of failures) {
  test(`keeps the stops and offers a retry when the shapes request ends in ${name}`, async ({ page }) => {
    await page.route(LINES, fail);
    const canvas = await openStops(page);
    const stops = await drawing(canvas);

    await modeButton(page, "Trazados").click();
    await expect(page.getByText("No se pudieron cargar los trazados")).toBeVisible();
    await expect(modeButton(page, "Trazados")).toHaveAttribute("aria-pressed", "true");
    expect(await changedPixels(page, stops, await drawing(canvas))).toBeLessThan(10);

    await page.unroute(LINES);
    await page.getByRole("button", { name: "Reintentar" }).click();
    await expect(page.getByText(/Trazados de todos los recorridos/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Reintentar" })).toHaveCount(0);
    await expect(modeButton(page, "Trazados")).toBeFocused();
    expect(await changedPixels(page, stops, await drawing(canvas))).toBeGreaterThan(250);
  });
}

test("hides the error in other views and retries when the shapes are chosen again", async ({ page }) => {
  await page.route(LINES, failures[0][1]);
  await openStops(page);
  await modeButton(page, "Trazados").click();
  await expect(page.getByText("No se pudieron cargar los trazados")).toBeVisible();
  await modeButton(page, "Paraderos").click();
  await expect(page.getByText("14 paraderos visibles")).toBeVisible();
  await expect(page.getByRole("button", { name: "Reintentar" })).toHaveCount(0);

  await page.unroute(LINES);
  await modeButton(page, "Trazados").click();
  await expect(page.getByText(/Trazados de todos los recorridos/)).toBeVisible();
});

test("keeps the stops while the shapes load, even if they are chosen twice", async ({ page }) => {
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => { release = resolve; });
  let requests = 0;
  await page.route(LINES, async (route) => {
    requests++;
    await waiting;
    await route.continue();
  });
  const canvas = await openStops(page);
  const stops = await drawing(canvas);
  await modeButton(page, "Trazados").click();
  await expect(page.getByText("Cargando trazados…")).toBeVisible();
  await modeButton(page, "Trazados").click();
  expect(await changedPixels(page, stops, await drawing(canvas))).toBeLessThan(10);
  release();
  await expect(page.getByText(/Trazados de todos los recorridos/)).toBeVisible();
  expect(requests).toBe(1);
});

test("draws the selected shapes again after leaving the page and coming back", async ({ page }) => {
  const canvas = await openStops(page);
  await modeButton(page, "Trazados").click();
  await expect(page.getByText(/Trazados de todos los recorridos/)).toBeVisible();
  const lines = await drawing(canvas);

  await page.getByRole("navigation", { name: "Secciones del análisis" }).getByRole("link", { name: "Paraderos", exact: true }).click();
  await expect(page).toHaveURL("/network/stops");
  await page.goBack();
  await expect(page).toHaveURL("/network");
  await expect(modeButton(page, "Trazados")).toHaveAttribute("aria-pressed", "true");
  await expect.poll(async () => changedPixels(page, lines, await drawing(canvas))).toBeLessThan(250);
});

for (const [name, fail] of failures) {
  test(`announces a stop popup ending in ${name} and recovers on retry`, async ({ page }) => {
    await page.route(STOP, fail);
    await openStops(page);
    await clickStop(page);
    await expect(page.getByRole("alert").filter({ hasText: "No se pudo cargar el detalle del paradero." })).toBeVisible();

    await page.unroute(STOP);
    await page.getByRole("button", { name: "Reintentar" }).click();
    const link = page.getByRole("link", { name: "Ver paradero Plaza de Maipú" });
    await expect(link).toBeFocused();
    await expect(page.locator(".maplibregl-popup")).toHaveCount(1);
  });
}

test("loads a stop popup again on a new click after a failure", async ({ page }) => {
  await page.route(STOP, failures[0][1]);
  await openStops(page);
  await clickStop(page);
  await expect(page.getByText("No se pudo cargar el detalle del paradero.")).toBeVisible();
  await page.getByRole("button", { name: "Cerrar detalle del paradero" }).click();
  await page.unroute(STOP);
  await clickStop(page);
  await expect(page.getByRole("link", { name: "Ver paradero Plaza de Maipú" })).toBeVisible();
});

test("discards a stop popup that fails after a newer click", async ({ page }) => {
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => { release = resolve; });
  let requests = 0;
  await page.route(STOP, async (route) => {
    if (++requests > 1) return route.continue();
    await waiting;
    await route.fulfill({ status: 500, body: "boom" });
  });
  await openStops(page);
  const first = page.waitForRequest(STOP);
  await clickStop(page);
  await first;
  await clickStop(page);
  await expect(page.getByRole("link", { name: "Ver paradero Plaza de Maipú" })).toBeVisible();
  const late = page.waitForResponse((response) => response.status() === 500);
  release();
  await (await late).finished();
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await expect(page.locator(".maplibregl-popup")).toHaveCount(1);
});

test("retries a failed stop popup of a route without selecting another stop", async ({ page }) => {
  test.slow();
  await page.route("**/api/network/stops/PB20", failures[0][1]);
  await page.goto("/routes/101");
  await expect(page.locator(".maplibregl-canvas")).toBeVisible();
  await expect(page.getByText("Cargando mapa…")).toBeHidden();
  await page.locator("ol").getByRole("button", { name: /Parque Recoleta/ }).click();
  await expect(page.getByRole("alert").filter({ hasText: "No se pudo cargar el detalle del paradero." })).toBeVisible();
  await page.unroute("**/api/network/stops/PB20");
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.getByRole("link", { name: "Ver paradero Parque Recoleta" })).toBeVisible();
});
