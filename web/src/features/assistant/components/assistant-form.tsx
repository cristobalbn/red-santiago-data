"use client";

import { CircleAlert, SendHorizontal } from "lucide-react";
import Link from "next/link";
import { useActionState, useState } from "react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

import { askAssistantAction, type AssistantState } from "../actions";
import { LIMITS } from "../limits";

export function AssistantForm() {
  const [state, action, pending] = useActionState<AssistantState, FormData>(askAssistantAction, { status: "idle" });
  const [question, setQuestion] = useState("");

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <form
        action={(data) => {
          // One id per submission, so a repeated request is not charged twice.
          data.set("requestId", crypto.randomUUID());
          action(data);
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
                    <Link href={source.href} className="underline underline-offset-4">Fuente: {source.label}</Link>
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
