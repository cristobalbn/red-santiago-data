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
    // Chromium on Linux emits mouse events at (0,0) while a page loads, with no pointer there. That is over the
    // sidebar, which then expands over the content and swallows clicks. No test points there, so drop them.
    // React derives mouseenter from mouseout as well as mouseover.
    await context.addInitScript(() => {
      for (const type of ["mouseover", "mouseout", "mousemove", "pointerover", "pointerout", "pointermove"]) {
        window.addEventListener(type, (event) => {
          const { clientX, clientY } = event as MouseEvent;
          if (clientX === 0 && clientY === 0) event.stopImmediatePropagation();
        }, true);
      }
    });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await use();
    expect(errors).toEqual([]);
  }, { auto: true }],
});

export { expect };
