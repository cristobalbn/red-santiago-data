import { describe, expect, it } from "vitest";

import { unsupportedFigures } from "./verify";

const data = '{"paraderos":11354,"km":7.4,"evaluado":"2026-12-13","inicio":"06:00"}';

describe("figures of an answer", () => {
  it.each([
    "Hay 11.354 paraderos.",
    "Hay 11354 paraderos y mide 7,4 km.",
    "Mide 7.4 km.",
    "Se evaluó el 13 de diciembre de 2026 y parte a las 06:00.",
    "No hay cifras que dar.",
  ])("accepts figures present in the data: %s", (answer) => {
    expect(unsupportedFigures(answer, data)).toEqual([]);
  });

  it.each([
    ["Hay 11.355 paraderos.", "11.355"],
    ["Son unos 11 mil paraderos.", "11"],
    ["Mide 7 km.", "7"],
    ["El 95% cumple.", "95"],
  ])("rejects figures that are not: %s", (answer, figure) => {
    expect(unsupportedFigures(answer, data)).toContain(figure);
  });
});

describe("codes of an answer", () => {
  const data = '{"paradero":"PA433","recorridos":["B02","101c"],"inicio":"2026-12-25"}';

  it("accepts codes present in the data", () => {
    expect(unsupportedFigures("El paradero pa433 tiene el B02 y el 101c.", data)).toEqual([]);
  });

  it("rejects an invented id even when its digits appear in the data", () => {
    expect(unsupportedFigures("El id de la carga fue F25.", data)).toEqual(["F25"]);
  });
});
