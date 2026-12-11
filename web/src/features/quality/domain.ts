import { z } from "zod";

/** Document written by processing/dbt/scripts/export_dq.py after each dbt build. */
export const dqDocumentSchema = z.object({
  invocation_id: z.string().min(1),
  generated_at: z.string(),
  built_from_run: z.string().min(1).nullish(),
  results: z.array(
    z.object({
      test_id: z.string(),
      rule: z.string(),
      test_name: z.string(),
      dataset: z.string(),
      column: z.string().nullable(),
      severity: z.string(),
      status: z.enum(["pass", "warn", "fail", "error", "skipped"]),
      failures: z.number().int().nonnegative(),
      message: z.string().nullable().optional(),
    }),
  ),
});
export type DqDocument = z.infer<typeof dqDocumentSchema>;

export type DqResultRow = {
  invocationId: string;
  testId: string;
  rule: string;
  testName: string;
  dataset: string;
  columnName: string | null;
  severity: string;
  status: string;
  passed: boolean;
  failingRows: number;
  message: string | null;
  checkedAt: Date;
};

export function toRows(document: DqDocument): DqResultRow[] {
  const checkedAt = new Date(document.generated_at.endsWith("Z") ? document.generated_at : `${document.generated_at}Z`);
  return document.results.map((result) => ({
    invocationId: document.invocation_id,
    testId: result.test_id,
    rule: result.rule,
    testName: result.test_name,
    dataset: result.dataset,
    columnName: result.column,
    severity: result.severity,
    status: result.status,
    // A warning is reported but does not break the contract.
    passed: result.status === "pass" || result.status === "warn",
    failingRows: result.failures,
    message: result.message ?? null,
    checkedAt,
  }));
}

/** What each dbt test checks (processing/dbt: models/*.yml, macros/tests.sql and tests/). */
export const RULE_DEFINITIONS: Record<string, string> = {
  unique: "El valor de la columna no se repite.",
  not_null: "La columna no tiene valores vacíos.",
  accepted_values: "La columna solo toma los valores permitidos.",
  in_range: "El valor está dentro del rango geográfico esperado.",
  unique_combination: "La combinación de columnas no se repite.",
  one_current_row_per_key: "Cada clave tiene exactamente una versión vigente.",
  valid_interval: "Las vigencias de cada versión son coherentes.",
  schedules_valid_times: "Los horarios tienen formato HH:MM y un tipo de día reconocido.",
  stops_coords_consistent: "Las dos coordenadas que entrega red.cl para un paradero coinciden.",
};

export type DqSummary = { total: number; passed: number; warnings: number; failed: number; compliance: number };

export function summarize(rows: Pick<DqResultRow, "status">[]): DqSummary {
  const total = rows.filter((row) => row.status !== "skipped").length;
  const strictPass = rows.filter((row) => row.status === "pass").length;
  const warnings = rows.filter((row) => row.status === "warn").length;
  const failed = rows.filter((row) => row.status === "fail" || row.status === "error").length;
  return {
    total,
    passed: strictPass,
    warnings,
    failed,
    compliance: total === 0 ? 0 : (strictPass + warnings) / total,
  };
}
