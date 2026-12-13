import "server-only";

import { z } from "zod";

import { tryAudit } from "@/server/audit";
import { db } from "@/server/db/client";
import { auditLogs } from "@/server/db/schema";
import { env } from "@/server/env";
import { converse } from "@/server/integrations/bedrock";

import { costMicroUsd, LIMITS } from "../limits";
import type { AssistantState } from "../state";
import { answerQuestion } from "./agent";
import { reserve, settle } from "./usage";

const text = z.string().trim().min(3).max(LIMITS.questionChars);
/** Anything else the client sends, such as earlier answers, is dropped. */
const form = z.object({ question: text, previous: z.array(text).max(LIMITS.previousQuestions).optional(), requestId: z.uuid() });

const LIMIT_MESSAGES = {
  duplicate: "Esa pregunta ya se envió.",
  user_limit: "Alcanzaste tu límite de preguntas de hoy. Se renueva a medianoche.",
  budget: "El asistente está en pausa porque alcanzó su presupuesto.",
};

export async function askAssistant(user: { id: string; permissions: string[] }, sent: unknown): Promise<AssistantState> {
  const question = String((sent as { question?: unknown } | null)?.question ?? "");
  const fail = (message: string): AssistantState => ({ status: "error", question, message });

  if (env().CHAT_ENABLED !== "true") return fail("El asistente está apagado.");
  const parsed = form.safeParse(sent);
  if (!parsed.success) return fail(`Escribe una pregunta de hasta ${LIMITS.questionChars} caracteres.`);
  const { requestId, previous } = parsed.data;
  const record = { userId: user.id, entity: "assistant", entityId: requestId };

  try {
    // The attempt is recorded before anything is spent; if it cannot be, nothing is.
    await db().insert(auditLogs).values({ ...record, action: "chat.ask", metadata: { question: parsed.data.question, followUp: Boolean(previous?.length) } });
    const reservation = await reserve(user.id, requestId);
    if (reservation !== "ok") {
      await tryAudit({ ...record, action: "chat.answer", metadata: { outcome: reservation } });
      return fail(LIMIT_MESSAGES[reservation]);
    }
    const result = await answerQuestion(parsed.data.question, user.permissions, converse, undefined, previous);
    const cost = costMicroUsd(result.inputTokens, result.outputTokens);
    await settle(requestId, cost, result.inputTokens, result.outputTokens);
    await tryAudit({
      ...record,
      action: "chat.answer",
      metadata: { outcome: result.outcome, tools: result.tools, inputTokens: result.inputTokens, outputTokens: result.outputTokens, costMicroUsd: cost },
    });
    return { status: "ok", question, answer: result.answer, sources: result.sources };
  } catch (error) {
    // The reservation stays: a call that failed may still have been billed.
    console.error("Assistant question failed", error instanceof Error ? error.name : "unknown");
    await tryAudit({ ...record, action: "chat.answer", metadata: { outcome: "error" } });
    return fail("No se pudo responder. Vuelve a intentarlo en unos minutos.");
  }
}
