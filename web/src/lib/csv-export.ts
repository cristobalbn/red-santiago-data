/**
 * Builds CSV text that Excel opens correctly: UTF-8 with BOM (accents), CRLF
 * line endings and every field quoted. Separator ";" because Excel in Spanish
 * locales (decimal comma) expects it. Empty values stay as empty fields.
 */
export function toCsv(header: string[], rows: (string | number | boolean | null | undefined)[][], separator = ";"): string {
  const quote = (value: string | number | boolean | null | undefined) => {
    if (value === null || value === undefined) return "";
    const text = typeof value === "number" ? String(value).replace(".", ",") : String(value);
    // Guard against formula injection when opened in a spreadsheet, whatever blank or invisible characters lead.
    const safe = typeof value !== "number" && /^(?:[\t\r\n]|[\s\p{C}]*[=+\-@])/u.test(text) ? `'${text}` : text;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  const lines = [header, ...rows].map((row) => row.map(quote).join(separator));
  return `${String.fromCharCode(0xfeff)}${lines.join("\r\n")}\r\n`;
}

/** Triggers a browser download of the CSV (client only). */
export function downloadCsv(filename: string, header: string[], rows: (string | number | boolean | null | undefined)[][]) {
  const blob = new Blob([toCsv(header, rows)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename.endsWith(".csv") ? filename : `${filename}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
