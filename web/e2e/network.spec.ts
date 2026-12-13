import { expect, test } from "./fixtures";
import { changedPixels, settledScreenshot } from "./map-helpers";

test("keeps the last map view when a delayed route request finishes", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  let release!: () => void;
  let requestStarted!: () => void;
  const waiting = new Promise<void>((resolve) => { release = resolve; });
  const started = new Promise<void>((resolve) => { requestStarted = resolve; });
  await page.route("**/api/network/lines", async (route) => {
    requestStarted();
    await waiting;
    await route.continue();
  });
  await page.goto("/network");
  await expect(page.getByText("Cargando mapa…")).toBeHidden();
  const canvas = page.locator(".maplibregl-canvas");
  const modes = page.getByRole("group", { name: "Vista del mapa" });
  await modes.getByRole("button", { name: "Paraderos" }).click();
  const original = await settledScreenshot(canvas);
  await modes.getByRole("button", { name: "Trazados" }).click();
  await started;
  await modes.getByRole("button", { name: "Paraderos" }).click();
  const response = page.waitForResponse((item) => item.url().endsWith("/api/network/lines"));
  release();
  expect((await response).ok()).toBe(true);
  await expect(modes.getByRole("button", { name: "Paraderos" })).toHaveAttribute("aria-pressed", "true");
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  const after = await settledScreenshot(canvas);
  // Compare rendered pixels with tolerance for GPU antialiasing. Measured: up to ~130 changed
  // pixels of noise, and over 500 when the late route shapes override the selected view.
  const changed = await changedPixels(page, original, after);
  expect(changed).toBeLessThan(250);
});

test("shows observed monthly trends without filling missing months", async ({ page }) => {
  await page.goto("/network?comuna=Recoleta");
  const trends = page.getByRole("table", { name: "Cambios observados por mes" });
  await expect(trends.getByRole("row").nth(1).getByRole("cell")).toHaveText(["noviembre de 2026", "0", "2"]);
  await expect(trends.getByRole("row").nth(2).getByRole("cell")).toHaveText(["septiembre de 2026", "1", "0"]);
  await expect(trends.getByRole("row")).toHaveCount(3);

  const panel = page.getByRole("region", { name: "Cambios observados por mes" });
  const november = panel.locator("details").filter({ hasText: "Recorridos de noviembre de 2026" });
  await expect(november.getByRole("listitem")).toHaveText([/2026-11-05.*Cambió horarios/, /2026-11-04.*Cambió paraderos.*Cambió trazado/]);

  await page.getByRole("combobox", { name: "Comuna", exact: true }).selectOption("Santiago");
  await expect(panel).toContainText("No hay cambios observados para los filtros seleccionados.");

  await page.getByRole("combobox", { name: "Comuna", exact: true }).selectOption("Recoleta");
  await november.getByRole("link", { name: "101" }).first().click();
  await expect(page).toHaveURL("/routes/101");
});

test("loads charts near the mobile viewport and preserves the summary when the map fails", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("https://tiles.openfreemap.org/styles/dark", async (route) => {
    await expect(page.getByText("Cargando mapa…")).toBeVisible();
    await route.abort();
  });
  await page.goto("/network");
  await expect(page.getByText("No se pudo cargar el mapa base. Revisa tu conexión.")).toBeVisible();
  await expect(page.getByLabel("La red en cifras")).toBeVisible();
  const hours = page.getByRole("region", { name: "Recorridos en servicio por hora" });
  await expect(hours.locator("canvas")).toHaveCount(0);
  await hours.scrollIntoViewIfNeeded();
  await expect(hours.locator("canvas")).toHaveCount(1);
});

test("filters the map, loads route shapes and changes the analysis tab", async ({ page }) => {
  await page.goto("/network");
  const publication = page.getByText(/^Datos de red.cl/);
  await expect(publication.locator("time")).toHaveAttribute("datetime", "2026-11-22T07:35:00.000Z");
  await expect(page.locator(".maplibregl-canvas")).toBeVisible();
  await expect(page.getByText("Cargando mapa…")).toBeHidden();
  await page.getByRole("group", { name: "Vista del mapa" }).getByRole("button", { name: "Paraderos" }).click();
  await expect(page.getByText("14 paraderos visibles")).toBeVisible();
  await page.getByRole("button", { name: "5", exact: true }).click();
  await expect(page.getByText("1 paraderos visibles")).toBeVisible();
  const request = page.waitForResponse((response) => response.url().endsWith("/api/network/lines"));
  await page.getByRole("button", { name: "Trazados" }).click();
  expect((await request).ok()).toBe(true);
  await expect(page.getByText(/Trazados de todos los recorridos/)).toBeVisible();

  const saturday = page.getByRole("button", { name: "Sábado", exact: true });
  await expect(page.getByRole("group", { name: "Tipo de día" }).getByRole("button")).toHaveText(["Sábado"]);
  await saturday.click();
  await expect(saturday).toHaveAttribute("aria-pressed", "true");
  const distance = page.getByRole("button", { name: "Kilómetros", exact: true });
  await distance.click();
  await expect(distance).toHaveAttribute("aria-pressed", "true");

  const tabs = page.getByRole("navigation", { name: "Secciones del análisis" });
  for (const [label, path] of [["Paraderos", "stops"], ["Recorridos", "routes"], ["Empresas", "operators"], ["Tiempos", "times"]]) {
    const tab = tabs.getByRole("link", { name: label, exact: true });
    await tab.click();
    await expect(page).toHaveURL(`/network/${path}`);
    await expect(tab).toHaveAttribute("aria-current", "page");
  }
});

test("resets stop pagination on filter changes", async ({ page }) => {
  await page.goto("/network/stops", { waitUntil: "domcontentloaded" });
  const pagination = page.getByRole("navigation", { name: "Paginación" });
  await expect(pagination).toContainText("1–12 de 14");
  await pagination.getByRole("button", { name: "Página siguiente" }).click();
  await expect(pagination).toContainText("13–14 de 14");
  await page.getByRole("combobox", { name: "Comuna", exact: true }).selectOption("Recoleta");
  await expect(pagination).toContainText("1–1 de 1");
});

test("shows published operator coverage", async ({ page }) => {
  await page.goto("/network/operators", { waitUntil: "domcontentloaded" });
  const operator = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: "Redbus Urbano", exact: true }) });
  await expect(operator).toContainText("5 recorridos · 52 km");
});

test("shows published departures for the selected day", async ({ page }) => {
  await page.goto("/network/times", { waitUntil: "domcontentloaded" });
  await page.getByRole("group", { name: "Tipo de día" }).getByRole("button", { name: "Sábado" }).click();
  const stats = page.getByRole("definition").filter({ hasText: /^(06:00|23:30|17,5 h)$/ });
  await expect(stats).toHaveText(["06:00", "23:30", "17,5 h"]);
});

test("searches routes without accents and opens the selected route", async ({ page }) => {
  await page.goto("/routes");
  const search = page.getByRole("searchbox", { name: "Buscar recorrido" });
  await expect(page.getByText("6 de 6 recorridos")).toBeVisible();
  await search.fill("maipu");
  await expect(page.getByText("5 de 6 recorridos")).toBeVisible();
  await search.fill("recoleta");
  await expect(page.getByText("1 de 6 recorridos")).toBeVisible();
  await page.getByRole("button", { name: "Limpiar filtros" }).click();
  await page.getByRole("combobox", { name: "Comuna", exact: true }).selectOption("Recoleta");
  await expect(page.getByText("1 de 6 recorridos")).toBeVisible();
  await page.getByRole("button", { name: "Más largos" }).click();
  await page.locator('a[href="/routes/101"]').click();
  await expect(page).toHaveURL("/routes/101");
});

test("plays the route, switches directions and opens the stop page", async ({ page }) => {
  // Two maps rendered in software take about 20 s on two CPUs, too close to the default 30 s.
  test.slow();
  await page.goto("/routes/101");
  await expect(page.locator(".maplibregl-canvas")).toBeVisible();
  await expect(page.getByText("Cargando mapa…")).toBeHidden();
  await page.getByRole("button", { name: "Recorrer el trazado" }).click();
  await expect(page.getByText(/Pasando por/)).toBeVisible();
  await expect(page.locator(".route-bus")).toBeVisible();
  await page.getByRole("button", { name: "Pausar el recorrido" }).click();
  await page.getByRole("button", { name: /Regreso ·/ }).click();
  await expect(page.locator(".route-bus")).toHaveCount(0);
  await page.getByPlaceholder("Nombre, código, comuna o calle").fill("Recoleta");
  await page.locator("ol").getByRole("button", { name: /Parque Recoleta/ }).click();
  await page.getByRole("link", { name: /Ver paradero/ }).click();
  await expect(page).toHaveURL("/stops/PB20");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Parque Recoleta");
});

test("keeps the network views within the mobile viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [path, content] of [
    ["/network", "Intensidad de servicio"],
    ["/network/compare", "Tabla comparativa y definiciones"],
    ["/routes", "6 de 6 recorridos"],
    ["/routes/101", "Paraderos"],
  ]) {
    await page.goto(path);
    await expect(page.getByText(content, { exact: true }).last()).toBeVisible();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  }
});

test("persists URL filters across tabs, compares comunas honestly and exposes indicator definitions", async ({ page }) => {
  await page.goto("/network", { waitUntil: "networkidle" }); // streamed content replaces nodes while loading

  // Expand indicator definitions with the keyboard.
  const summary = page.locator("summary", { hasText: "Definiciones de indicadores y alcance" });
  await summary.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText(/Cantidad de recorridos vigentes publicados por red\.cl/)).toBeVisible();

  // Filter by comuna and verify URL + scope update.
  await page.getByRole("combobox", { name: "Comuna", exact: true }).selectOption("Recoleta");
  await expect(page).toHaveURL(/\/network\?comuna=Recoleta/);
  await expect(page.getByText(/Alcance filtrado \(comuna «Recoleta»\): 1 de 5 recorridos listados/)).toBeVisible();

  // Filters persist when switching tabs.
  const tabs = page.getByRole("navigation", { name: "Secciones del análisis" });
  await tabs.getByRole("link", { name: /Comparar/ }).click();
  await expect(page).toHaveURL(/\/network\/compare\?comuna=Recoleta/);
  await expect(page.getByRole("heading", { name: "Tabla comparativa y definiciones" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Recorridos que conectan ambas comunas" })).toBeVisible();

  // Honest single-operator state when only one operator exists in fixtures.
  await page.getByRole("group", { name: "Dimensión a comparar" }).getByRole("button", { name: "Operadores" }).click();
  await expect(page.getByText("Solo hay un operador en esta selección")).toBeVisible();

  // Switch to stops tab: comuna filter is still in URL and applied.
  await tabs.getByRole("link", { name: /Paraderos/ }).click();
  await expect(page).toHaveURL(/\/network\/stops\?comuna=Recoleta/);
  await expect(page.getByRole("navigation", { name: "Paginación" })).toContainText("1–1 de 1");

  // Clearing filters removes URL params and restores full list.
  await page.getByRole("button", { name: "Limpiar filtros" }).click();
  await expect(page).toHaveURL("/network/stops");
  await expect(page.getByRole("navigation", { name: "Paginación" })).toContainText("1–12 de 14");
});

test("searches all stops on the server, keeping the filters and the CSV in step", async ({ page }) => {
  await page.goto("/network/stops?comuna=Maip%C3%BA", { waitUntil: "networkidle" });
  const search = page.getByRole("searchbox", { name: "Buscar paradero" });
  const pagination = page.getByRole("navigation", { name: "Paginación" });
  // Typed, to show that the text survives the navigation it triggers.
  await search.pressSequentially("PLAZA de maipu", { delay: 40 });
  await expect(page).toHaveURL(/comuna=Maip%C3%BA&q=PLAZA\+de\+maipu$/);
  await expect(page.getByText(/1 coincide con «PLAZA de maipu»/)).toBeVisible();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("PLAZA de maipu");
  await expect(pagination).toContainText("1–1 de 1");

  const href = await page.getByRole("link", { name: "Exportar paraderos CSV" }).getAttribute("href");
  const csv = await (await page.request.get(href!)).text();
  expect(csv.trim().split("\n")).toHaveLength(2);
  expect(csv).toContain("Plaza de Maipú");

  await search.fill("no existe");
  await expect(page.getByText("Ningún paradero coincide con los filtros.")).toBeVisible();

  await page.getByRole("navigation", { name: "Secciones del análisis" }).getByRole("link", { name: "Paraderos" }).click();
  await expect(page).toHaveURL(/\/network\/stops\?comuna=Maip%C3%BA$/);
  await expect(search).toHaveValue("");
  await expect(pagination).toContainText("1–1 de 1");
});

test("leaves retired routes out of the figures but still finds and opens them", async ({ page }) => {
  await page.goto("/network/routes", { waitUntil: "networkidle" });
  await expect(page.getByText(/Alcance: 5 recorridos en la publicación confirmada/)).toBeVisible();
  await expect(page.locator('a[href="/routes/199"]')).toHaveCount(0);
  const href = await page.getByRole("link", { name: "Exportar recorridos CSV" }).getAttribute("href");
  expect(await (await page.request.get(href!)).text()).not.toContain("199");

  await page.goto("/network/operators", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { name: "Redbus Urbano", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Operador Antiguo" })).toHaveCount(0);

  await page.goto("/routes", { waitUntil: "networkidle" });
  await page.getByRole("searchbox", { name: "Buscar recorrido" }).fill("199");
  const found = page.locator('a[href="/routes/199"]');
  await expect(found).toContainText("Dado de baja");
  await found.click();
  await expect(page).toHaveURL("/routes/199");
  await expect(page.getByRole("note").filter({ hasText: "red.cl ya no publica este recorrido" })).toBeVisible();
});
