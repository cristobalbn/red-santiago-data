import type { Locator, Page } from "@playwright/test";

import { expect } from "./fixtures";

// Tiles and labels fade in after the map reports it has loaded: capture only once two frames in a row match.
export async function settledScreenshot(canvas: Locator, options?: Parameters<Locator["screenshot"]>[0]) {
  let previous = await canvas.screenshot(options);
  await expect.poll(async () => {
    await canvas.page().waitForTimeout(250);
    const current = await canvas.screenshot(options);
    const same = current.equals(previous);
    previous = current;
    return same;
  }).toBe(true);
  return previous;
}

/** Pixels that differ between two screenshots, with tolerance for GPU antialiasing. */
export function changedPixels(page: Page, before: Buffer, after: Buffer) {
  return page.evaluate(async ([beforePng, afterPng]) => {
    const pixels = async (encoded: string) => {
      const bytes = Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d")!;
      context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, image.width, image.height).data;
    };
    const first = await pixels(beforePng);
    const second = await pixels(afterPng);
    let count = 0;
    for (let index = 0; index < first.length; index += 4) {
      if (Math.abs(first[index] - second[index]) > 10 || Math.abs(first[index + 1] - second[index + 1]) > 10 || Math.abs(first[index + 2] - second[index + 2]) > 10) count++;
    }
    return count;
  }, [before.toString("base64"), after.toString("base64")]);
}
