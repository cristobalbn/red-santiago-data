import { FlaskConical } from "lucide-react";

/** Shown at the top of every tab that mixes real entities with simulated metrics. */
export function DemoNotice({ real }: { real: string }) {
  return (
    <div role="note" className="flex items-start gap-3 rounded-2xl border border-dashed border-caution/40 bg-caution/5 px-4 py-3 text-sm">
      <FlaskConical className="mt-0.5 size-4 shrink-0 text-caution" aria-hidden />
      <p className="text-pretty">
        <span className="font-semibold">Vista de demostración.</span>{" "}
        <span className="text-muted-foreground">
          {real} son reales; las métricas marcadas como «Simulado» se generan para mostrar el diseño y no son mediciones.
        </span>
      </p>
    </div>
  );
}
