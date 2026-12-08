import { describe, expect, it } from "vitest";

import { SWEEP_BANDS, sweepBands, sweepLight } from "./sweep";

describe("network map sweep", () => {
  it("orders stops from the middle of the network outwards", () => {
    const bands = sweepBands([[-70.65, -33.45], [-70.65, -33.46], [-70.65, -33.55], [-70.65, -33.45], [-70.65, -33.44]]);
    expect(bands[0]).toBe(0);
    expect(bands[2]).toBe(SWEEP_BANDS - 1);
    expect(bands[1]).toBeGreaterThan(bands[0]);
    expect(sweepBands([])).toEqual([]);
    expect(sweepBands([[-70.65, -33.45]])).toEqual([0]);
  });

  it("starts and ends dark in every band", () => {
    for (let band = 0; band < SWEEP_BANDS; band++) {
      expect(sweepLight(band, 0)).toBe(0);
      expect(sweepLight(band, 1)).toBe(0);
    }
    expect(sweepLight(0, 1 / 19)).toBeCloseTo(1);
  });
});
