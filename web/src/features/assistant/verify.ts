/**
 * Every figure and code of an answer must come from the data the model was given
 * (or from the question). The model writes prose; it never gets to introduce one.
 */

/** Digits with their separators: "1.234", "7,4", "2026-12-13" gives 2026, 12 and 13. */
const NUMBER = /\d+(?:[.,]\d+)*/g;
/** Codes and ids that start with letters ("B02", "PA433"): their digits alone prove nothing. */
const CODE = /(?<![\p{L}\d])\p{L}+-?\d[\p{L}\d]*/gu;

/** The readings a figure admits: Spanish ("1.234,5") or the dot decimals of JSON. */
function readings(token: string): number[] {
  const spanish = Number(token.replaceAll(".", "").replace(",", "."));
  const plain = Number(token.replaceAll(",", ""));
  return [spanish, plain].filter(Number.isFinite);
}

const codes = (text: string) => text.match(CODE) ?? [];

export function unsupportedFigures(answer: string, sources: string): string[] {
  const known = new Set((sources.match(NUMBER) ?? []).flatMap(readings));
  const knownCodes = new Set(codes(sources).map((code) => code.toUpperCase()));
  return [
    ...(answer.match(NUMBER) ?? []).filter((token) => !readings(token).some((value) => known.has(value))),
    ...codes(answer).filter((code) => !knownCodes.has(code.toUpperCase())),
  ];
}
