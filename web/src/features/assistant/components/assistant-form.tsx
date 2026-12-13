"use client";

import { CircleAlert, SendHorizontal } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

import { LIMITS } from "../limits";
import type { AssistantState } from "../state";

async function send(question: string, previous: string[]): Promise<AssistantState> {
  try {
    const response = await fetch("/api/assistant", {
      method: "POST",
      headers: { "content-type": "application/json" },
      // One id per submission, so a repeated request is not charged twice.
      body: JSON.stringify({ question, previous: previous.length ? previous : undefined, requestId: crypto.randomUUID() }),
    });
    const body = (await response.json()) as AssistantState;
    return body.status === "error" ? { ...body, question } : body;
  } catch {
    return { status: "error", question, message: "No se pudo enviar la pregunta. Revisa tu conexión y vuelve a intentarlo." };
  }
}

export function AssistantForm({ onSource }: { onSource?: () => void }) {
  const [state, setState] = useState<AssistantState>({ status: "idle" });
  const [pending, setPending] = useState(false);
  const [question, setQuestion] = useState("");
  // Only the words of the last answered questions travel with the next one.
  const [previous, setPrevious] = useState<string[]>([]);

  return (
    <div className="flex flex-col gap-4">
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (pending) return;
          setPending(true);
          const next = await send(question, previous);
          setState(next);
          if (next.status === "ok") setPrevious((asked) => [...asked, next.question].slice(-LIMITS.previousQuestions));
          setPending(false);
        }}
        className="flex flex-col gap-3"
      >
        <label htmlFor="question" className="text-sm font-medium">Tu pregunta</label>
        <Textarea
          id="question"
          name="question"
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          maxLength={LIMITS.questionChars}
          required
          placeholder="Por ejemplo: ¿cuántos paraderos tiene el recorrido 101?"
        />
        {previous.length ? (
          <div className="flex items-start justify-between gap-2 text-xs text-muted-foreground">
            <p className="[overflow-wrap:anywhere]">La siguiente pregunta continúa desde: «{previous.at(-1)}»</p>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={pending}
              onClick={(event) => {
                setPrevious([]);
                setState({ status: "idle" });
                setQuestion("");
                event.currentTarget.form?.querySelector("textarea")?.focus();
              }}
            >
              Empezar de nuevo
            </Button>
          </div>
        ) : null}
        <Button type="submit" disabled={pending} className="self-start">
          <SendHorizontal className="size-4" aria-hidden />
          {pending ? "Consultando…" : "Preguntar"}
        </Button>
      </form>

      <div aria-live="polite">
        {state.status === "error" ? (
          <p role="alert" className="flex items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            {state.message}
          </p>
        ) : null}
        {state.status === "ok" ? (
          <article className="space-y-3 rounded-xl border bg-card px-4 py-4">
            <h2 className="text-sm font-medium text-muted-foreground [overflow-wrap:anywhere]">{state.question}</h2>
            {/* Plain text on purpose: no Markdown, images or links written by the model. */}
            <p className="text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{state.answer}</p>
            {state.sources.length ? (
              <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                {state.sources.map((source) => (
                  <li key={source.href}>
                    <Link href={source.href} onClick={onSource} className="underline underline-offset-4">Fuente: {source.label}</Link>
                  </li>
                ))}
              </ul>
            ) : null}
          </article>
        ) : null}
      </div>
    </div>
  );
}
