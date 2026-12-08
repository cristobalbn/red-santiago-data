import { readFileSync } from "node:fs";

import { encryptToken, SESSION_COOKIE, SESSION_TTL_SECONDS } from "../src/server/auth/session-token";
import { appUrl, testEnv } from "./environment";
import { expect, test } from "./fixtures";

test("sends the security headers on pages, errors, redirects and build assets", async ({ page, request }) => {
  const response = (await page.goto("/network"))!;
  const asset = await page.locator('script[src^="/_next/static/"]').first().getAttribute("src");
  const answers = [response.headers(), (await request.get(asset!)).headers(), (await request.get("/admin", { maxRedirects: 0 })).headers()];
  for (const headers of answers) {
    expect(headers["strict-transport-security"]).toBe("max-age=31536000");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["permissions-policy"]).toContain("geolocation=()");
    expect(headers["x-robots-tag"]).toBe("noindex, nofollow");
    expect(headers["x-powered-by"]).toBeUndefined();
  }
  const policy = response.headers()["content-security-policy"];
  expect(policy).toContain("frame-ancestors 'none'");
  expect(policy).toContain("object-src 'none'");
  expect(policy).toContain(`form-action 'self' ${testEnv.AUTH_DOMAIN}`);
  expect(policy).not.toContain("unsafe-eval");
});

test("the content security policy blocks nothing the app uses", async ({ page }) => {
  test.setTimeout(90_000);
  const violations: string[] = [];
  page.on("console", (message) => {
    if (message.text().includes("Content Security Policy")) violations.push(message.text());
  });
  for (const path of ["/network", "/network/stops", "/routes/101", "/stops/PB20", "/explorer", "/admin", "/monitoring"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
  }
  expect(violations).toEqual([]);
});

test.describe("what reaches the browser of someone with one page", () => {
  test.use({ userRole: "viewer" });

  test("neither the documents nor the scripts name what a viewer cannot open", async ({ page }) => {
    test.setTimeout(90_000);
    const bodies: Promise<{ url: string; text: string }>[] = [];
    page.on("response", (response) => {
      const type = response.headers()["content-type"] ?? "";
      if (/html|javascript|x-component/.test(type)) {
        bodies.push(response.text().then((text) => ({ url: response.url(), text }), () => ({ url: response.url(), text: "" })));
      }
    });
    for (const path of ["/network", "/network/compare", "/routes", "/routes/101", "/stops/PB20", "/catalog", "/overview", "/pipelines", "/sources", "/monitoring", "/quality"]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
    }
    const leaks = (await Promise.all(bodies)).flatMap(({ url, text }) =>
      ["Usuarios y auditoría", "admin:users", '"/admin"', '"/explorer"', "Explorador SQL"]
        .filter((word) => text.includes(word))
        .map((word) => `${word} in ${url}`));
    expect(leaks).toEqual([]);
  });
});

test("signing out is not blocked by the policy", async ({ context, page, userRole }) => {
  void userRole;
  // A throwaway session version: signing out must not revoke the shared admin used by other specs.
  const value = await encryptToken({ userId: "00000000-0000-4000-8000-000000000000", sub: "x", email: "x@example.test", name: null, sv: 0 }, testEnv.AUTH_SESSION_SECRET, SESSION_TTL_SECONDS);
  await page.goto("/network");
  await context.addCookies([{ name: SESSION_COOKIE, value, url: appUrl, httpOnly: true, sameSite: "Lax" }]);
  // Leave the (0,0) spot Chromium may report while loading, or the hover below is not seen as entering the sidebar.
  await page.mouse.move(720, 450);
  await page.getByRole("navigation", { name: "Navegación principal" }).hover();
  // The browser follows the redirect to Cognito only if form-action allows it (the fixture then drops it).
  const cognito = page.waitForRequest((sent) => sent.url().startsWith(`${testEnv.AUTH_DOMAIN}/logout`));
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await cognito;
});

test("the proxy also covers the route manifest, trailing slashes and malformed escapes", async ({ page }) => {
  const buildId = readFileSync(".next/BUILD_ID", "utf8").trim();
  const manifest = await page.request.get(`/_next/static/${buildId}/_ssgManifest.js`);
  expect(await manifest.text()).not.toContain("[database]");

  const slash = await page.request.get("/admin/", { maxRedirects: 0 });
  expect(slash.headers()["content-security-policy"]).toBeTruthy();

  for (const path of ["/routes/%ff", "/stops/%ff", "/api/network/stops/%ff"]) {
    const response = await page.request.get(path);
    expect(response.status(), path).toBe(404);
    expect(response.headers()["content-security-policy"], path).toBeTruthy();
  }
});
