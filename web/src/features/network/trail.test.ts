import { describe, expect, it } from "vitest";

import { trail } from "./trail";

const stops = (expression: unknown[]) => expression.slice(3).filter((_, i) => i % 2 === 0) as number[];

describe("route trail", () => {
  it("brightens from start to end when nothing is riding it", () => {
    expect(trail("#000000", null).slice(3)).toEqual([0, "rgba(0,0,0,1)", 1, "rgba(140,140,140,1)"]);
    expect(trail("#000000", 1)).toEqual(trail("#000000", null));
  });

  it("keeps the gradient stops ascending wherever the head is", () => {
    for (const head of [0, 0.0001, 0.05, 0.5, 0.999]) {
      const positions = stops(trail("#ff5265", head));
      expect(positions).toEqual([...positions].sort((a, b) => a - b));
      expect(new Set(positions).size).toBe(positions.length);
    }
  });
});
