import { Panel } from "@/components/dashboard/panel";
import { StatusPill } from "@/components/dashboard/status-pill";
import { RULE_DEFINITIONS } from "@/features/quality/domain";
import { formatDateTime } from "@/lib/format";

import type { DatasetQuality } from "../server/queries";

const MESSAGE = {
  unreadable: "Desconocida: no se pudieron leer los resultados publicados.",
  none: "La última evaluación de dbt no tiene pruebas para esta tabla.",
} as const;

export function DatasetQualityPanel({ quality }: { quality: DatasetQuality }) {
  // Without the Quality view the panel does not exist, rather than naming it.
  if (quality.state === "restricted") return null;
  return (
    <Panel
      id="dataset-quality"
      title="Calidad"
      description={quality.state === "evaluated" ? `Evaluada el ${formatDateTime(quality.checkedAt)}.` : undefined}
    >
      {quality.state === "evaluated" ? (
        <ul className="flex flex-col gap-2.5">
          {quality.results.map((result) => (
            <li key={result.testId} className="flex flex-wrap items-center gap-2.5 text-sm">
              <StatusPill tone={result.status === "pass" ? "positive" : result.passed ? "caution" : result.status === "skipped" ? "neutral" : "critical"}>
                {result.status === "pass" ? "OK" : result.status === "warn" ? "Advertencia" : result.status === "skipped" ? "Omitida" : "Falla"}
              </StatusPill>
              <span className="font-mono">{result.columnName ?? "tabla"}</span>
              <span className="text-muted-foreground">{RULE_DEFINITIONS[result.rule] ?? result.rule}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{MESSAGE[quality.state]}</p>
      )}
    </Panel>
  );
}
