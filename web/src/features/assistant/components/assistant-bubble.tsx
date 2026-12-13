"use client";

import { MessageCircle, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";

import { AssistantForm } from "./assistant-form";

/** A corner button that opens the assistant over the current page, without blocking it. */
export function AssistantBubble() {
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const bubble = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (open) panel.current?.querySelector("textarea")?.focus();
  }, [open]);

  const close = () => {
    setOpen(false);
    bubble.current?.focus();
  };
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (open && event.key === "Escape") close();
  };

  return (
    <div onKeyDown={onKeyDown}>
      {/* Hidden rather than unmounted: the last answer is still there when it is opened again. */}
      <div
        ref={panel}
        id="assistant-panel"
        role="dialog"
        aria-labelledby="assistant-title"
        hidden={!open}
        className="fixed right-4 bottom-20 z-40 max-h-[min(70dvh,36rem)] w-[min(24rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl border bg-card p-4 shadow-raised"
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <h2 id="assistant-title" className="font-semibold tracking-tight">Asistente</h2>
            <p className="text-xs text-muted-foreground">
              Preguntas sobre los datos que ya puedes ver. Cada respuesta indica de dónde salen sus cifras y puede equivocarse.
            </p>
          </div>
          <Button variant="ghost" size="icon" onClick={close} aria-label="Cerrar asistente">
            <X className="size-4" aria-hidden />
          </Button>
        </div>
        <AssistantForm onSource={() => setOpen(false)} />
      </div>
      <button
        ref={bubble}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls="assistant-panel"
        aria-label={open ? "Ocultar asistente" : "Abrir asistente"}
        className="fixed right-4 bottom-4 z-40 grid size-12 place-items-center rounded-full bg-primary text-primary-foreground shadow-raised outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        <MessageCircle className="size-5" aria-hidden />
      </button>
    </div>
  );
}
