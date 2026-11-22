import { cn } from "@/lib/utils";

/**
 * Says where a panel's numbers come from. "simulated" marks demo metrics built on
 * top of real entities, so nobody mistakes them for measurements.
 */
export function SourceBadge({ source, className }: { source: "real" | "simulated"; className?: string }) {
  const simulated = source === "simulated";
  return (
    <span
      title={simulated ? "Valores generados para mostrar el diseño; no son mediciones." : "Datos del data lake (Silver/Gold)."}
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[0.6875rem] font-medium whitespace-nowrap",
        simulated ? "border-dashed border-caution/40 text-caution" : "border-border text-muted-foreground",
        className,
      )}
    >
      <span aria-hidden className={cn("size-1.5 rounded-full", simulated ? "bg-caution" : "bg-positive")} />
      {simulated ? "Simulado" : "Real"}
    </span>
  );
}
