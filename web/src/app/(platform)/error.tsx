"use client";

import { Button } from "@/components/ui/button";

/** Failures while rendering a section: no internal details, with a way to retry. */
export default function SectionError({ reset }: { reset: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-start gap-3 rounded-2xl border bg-card p-6">
      <h1 className="text-lg font-semibold">No se pudo cargar esta sección</h1>
      <p className="text-sm text-muted-foreground">Vuelve a intentarlo en unos minutos.</p>
      <Button type="button" variant="outline" onClick={reset}>
        Reintentar
      </Button>
    </div>
  );
}
