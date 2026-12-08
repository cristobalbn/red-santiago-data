import { describe, expect, it } from "vitest";

import { countUpText } from "./count-up";

describe("countUpText", () => {
  it("counts keeping the Chilean format", () => {
    expect(countUpText("11.540", 0.5)).toBe("5.770");
    expect(countUpText("2.480,6 km", 0.5)).toBe("1.240,3 km");
    expect(countUpText("98,5 %", 0)).toBe("0,0 %");
    expect(countUpText("11.540", 1)).toBe("11.540");
  });

  it("leaves times and placeholders alone", () => {
    for (const value of ["05:30", "—", "Sin datos", "3 de 4"]) expect(countUpText(value, 0.5)).toBe(value);
  });
});
