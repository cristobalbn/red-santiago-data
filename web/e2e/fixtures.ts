import { expect, test as base } from "@playwright/test";

import { encryptToken, SESSION_COOKIE, SESSION_TTL_SECONDS } from "../src/server/auth/session-token";
import { appUrl, testEnv } from "./environment";
import { testUsers } from "./setup";

export const test = base.extend<{ isolateBrowser: void; userRole: keyof typeof testUsers }>({
  userRole: ["admin", { option: true }],
  isolateBrowser: [async ({ context, page, userRole }, use) => {
    const value = await encryptToken(testUsers[userRole], testEnv.AUTH_SESSION_SECRET, SESSION_TTL_SECONDS);
    await context.addCookies([{ name: SESSION_COOKIE, value, url: appUrl, httpOnly: true, sameSite: "Lax" }]);
    await context.route((url) => url.origin !== appUrl, async (route) => {
      if (route.request().url() === "https://tiles.openfreemap.org/styles/dark") {
        await route.fulfill({
          json: { version: 8, sources: {}, layers: [{ id: "background", type: "background" }] },
          headers: { "access-control-allow-origin": "*" },
        });
      } else {
        await route.abort();
      }
    });
    // Chromium on Linux emits a mouseover at (0,0) while a page loads. That is over the sidebar, which then
    // expands over the content and swallows clicks, so move the pointer onto the content after navigating.
    const goto = page.goto.bind(page);
    page.goto = async (url, options) => {
      const response = await goto(url, options);
      await page.mouse.move(720, 450);
      return response;
    };
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await use();
    expect(errors).toEqual([]);
  }, { auto: true }],
});

export { expect };
