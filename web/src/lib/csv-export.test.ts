import { describe, expect, it } from "vitest";

import { toCsv } from "./csv-export";

const BOM = String.fromCharCode(0xfeff);

describe("toCsv", () => {
  it("quotes fields, escapes quotes and uses Excel-friendly separators", () => {
    const csv = toCsv(["Paradero", "Valor"], [['Metro "La Moneda"', 1.5], [null, 3]]);
    // Empty values stay as empty fields; Excel reads them as blank cells.
    expect(csv).toBe(`${BOM}"Paradero";"Valor"\r\n"Metro ""La Moneda""";"1,5"\r\n;"3"\r\n`);
  });

  it("neutralizes formulas hidden behind any mix of blank or invisible characters", () => {
    for (const text of [" \t=1+1", "\f=1+1", " =1+1", "​=1+1", "\u0000@SUM(1)"]) {
      expect(toCsv(["a"], [[text]])).toBe(`${BOM}"a"\r\n"'${text}"\r\n`);
    }
  });

  it("neutralizes spreadsheet formulas in text (including leading spaces) but not in numbers", () => {
    expect(toCsv(["a"], [["=HYPERLINK(1)"], [" =SUM(A1:A2)"], ["+cmd"], ["@SUM(1)"], [-5]])).toBe(
      `${BOM}"a"\r\n"'=HYPERLINK(1)"\r\n"' =SUM(A1:A2)"\r\n"'+cmd"\r\n"'@SUM(1)"\r\n"-5"\r\n`,
    );
  });
});
