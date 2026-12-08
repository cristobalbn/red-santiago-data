import { formatNumber } from "@/lib/format";

import type { listOperatorsForAnalysis } from "../../server/queries";

export function OperatorsAnalysis({ operators }: { operators: Awaited<ReturnType<typeof listOperatorsForAnalysis>> }) {
  return (
    <section aria-labelledby="operators-title" className="flex flex-col gap-3">
      <h2 id="operators-title" className="sr-only">Empresas operadoras</h2>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {operators.map((o, i) => {
          const color = o.color ?? "var(--muted-foreground)";
          return (
            <li
              key={o.name}
              className="group/op relative flex flex-col gap-4 overflow-hidden rounded-2xl border bg-card p-5 shadow-surface transition-[box-shadow,transform] duration-(--duration-base) hover:-translate-y-0.5 hover:shadow-raised motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-1"
              style={{ animationDelay: `${i * 40}ms`, animationFillMode: "both" }}
            >
              <span aria-hidden className="absolute inset-x-0 top-0 h-1" style={{ background: color }} />
              <h3 className="font-semibold tracking-tight">{o.name}</h3>
              <p className="text-sm text-muted-foreground tabular-nums">
                {formatNumber(o.routes)} recorridos · {formatNumber(Math.round(o.meters / 1000))} km
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
