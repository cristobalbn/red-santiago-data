"use client";

import { SlidersHorizontal, X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";

import { buildNetworkSearchParams, hasActiveFilters, parseNetworkFilters } from "../filters";

export function NetworkFilterBar({ operators, comunas }: { operators: string[]; comunas: string[] }) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const filters = parseNetworkFilters(searchParams);

  if (operators.length === 0 && comunas.length === 0) return null;

  const update = (patch: { operator?: string | null; comuna?: string | null }) => {
    const next = {
      operator: patch.operator !== undefined ? patch.operator : filters.operator,
      comuna: patch.comuna !== undefined ? patch.comuna : filters.comuna,
    };
    const params = buildNetworkSearchParams(next, new URLSearchParams(searchParams.toString()));
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  const active = hasActiveFilters(filters);

  return (
    <section
      aria-label="Filtros del análisis"
      className="flex flex-col gap-3 rounded-2xl border bg-card/85 p-3 shadow-surface sm:flex-row sm:flex-wrap sm:items-center sm:px-4"
    >
      <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <SlidersHorizontal className="size-3.5 shrink-0" aria-hidden />
        <span>Filtrar red</span>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center">
        <label className="min-w-0">
          <span className="sr-only">Operador</span>
          <NativeSelect
            value={filters.operator ?? ""}
            onChange={(event) => update({ operator: event.target.value || null })}
            className="h-9 w-full sm:w-52"
          >
            <option value="">Todos los operadores</option>
            {operators.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="min-w-0">
          <span className="sr-only">Comuna</span>
          <NativeSelect
            value={filters.comuna ?? ""}
            onChange={(event) => update({ comuna: event.target.value || null })}
            className="h-9 w-full sm:w-48"
          >
            <option value="">Todas las comunas</option>
            {comunas.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </NativeSelect>
        </label>
        {active ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => update({ operator: null, comuna: null })}
            className="justify-self-start"
          >
            <X className="size-3.5" aria-hidden />
            Limpiar filtros
          </Button>
        ) : null}
      </div>
    </section>
  );
}
