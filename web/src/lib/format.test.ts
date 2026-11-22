import { describe, expect, it } from "vitest";

import { formatDuration } from "./format";

describe("formatDuration", () => {
  const start = new Date("2026-11-22T07:00:00Z");
  const after = (s: number) => new Date(start.getTime() + s * 1000);

  it.each([
    [42, "42 s"],
    [1264, "21 min 4 s"],
    [7260, "2 h 1 min"],
  ])("%i seconds -> %s", (seconds, expected) => {
    expect(formatDuration(start, after(seconds))).toBe(expected);
  });

  it("shows a dash while running", () => {
    expect(formatDuration(start, null)).toBe("—");
  });
});
