/**
 * Guards for the SQL explorer. Pure functions, unit tested.
 *
 * Defense in depth: this validation rejects anything that is not a single
 * read-only query, only the first rows are read back (the user's ORDER BY is
 * preserved because the SQL is not rewritten), the Athena workgroup has a
 * per-query scan cutoff and (in AWS) the web role only has read permissions.
 */

export const MAX_ROWS = 500;
export const MAX_SQL_LENGTH = 10_000;

const FORBIDDEN = [
  "alter", "analyze", "call", "create", "deallocate", "delete", "describe", "drop", "execute",
  "grant", "insert", "merge", "msck", "optimize", "prepare", "refresh", "repair", "reset",
  "revoke", "set", "unload", "update", "use", "vacuum",
];

export type SqlCheck = { ok: true; sql: string } | { ok: false; error: string };

/** Removes comments and the contents of string literals / quoted identifiers. */
export function stripLiteralsAndComments(sql: string): string {
  return sql
    .replace(/--[^\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/'(?:[^']|'')*'/g, "''")
    .replace(/"(?:[^"]|"")*"/g, '""');
}

export function checkReadOnlySql(input: string): SqlCheck {
  const sql = input.trim().replace(/;\s*$/, "");
  if (!sql) return { ok: false, error: "Escribe una consulta." };
  if (sql.length > MAX_SQL_LENGTH) return { ok: false, error: "La consulta es demasiado larga." };

  const code = stripLiteralsAndComments(sql).toLowerCase();
  if (code.includes(";")) return { ok: false, error: "Solo se permite una sentencia." };
  if (!/^\s*(select|with)\b/.test(code)) {
    return { ok: false, error: "Solo se permiten consultas de lectura (SELECT o WITH)." };
  }
  const found = FORBIDDEN.find((word) => new RegExp(`\\b${word}\\b`).test(code));
  if (found) return { ok: false, error: `Palabra no permitida en el explorador: ${found.toUpperCase()}.` };
  return { ok: true, sql };
}

/** Athena on-demand price: USD 5 per TB scanned, 10 MB minimum per query. */
export function estimateCostUsd(bytesScanned: number): number {
  const billed = Math.max(bytesScanned, 10 * 1024 * 1024);
  return (billed / 1024 ** 4) * 5;
}
