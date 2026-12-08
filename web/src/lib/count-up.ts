const NUMBER = /^(\d{1,3}(?:\.\d{3})*|\d+)(,\d+)?( ?(?:%|km|h))?$/;

/**
 * Frame `t` (0 to 1) of a number already formatted for es-CL, keeping its shape.
 * Anything that is not a plain figure (a time, a dash) comes back unchanged.
 */
export function countUpText(value: string, t: number): string {
  const match = NUMBER.exec(value);
  if (!match || t >= 1) return value;
  const [, integer, decimals = "", unit = ""] = match;
  const digits = Math.max(0, decimals.length - 1);
  const target = Number(`${integer.replaceAll(".", "")}.${decimals.slice(1) || 0}`);
  const figure = (target * t).toLocaleString("es-CL", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    useGrouping: integer.includes("."),
  });
  return `${figure}${unit}`;
}
