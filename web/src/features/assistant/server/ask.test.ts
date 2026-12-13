import { beforeEach, describe, expect, it, vi } from "vitest";

import { converse } from "@/server/integrations/bedrock";

import { answerQuestion } from "./agent";
import { askAssistant } from "./ask";

const values = vi.fn();

vi.mock("@/server/audit", () => ({ tryAudit: vi.fn() }));
vi.mock("@/server/db/client", () => ({ db: () => ({ insert: () => ({ values }) }) }));
vi.mock("@/server/env", () => ({ env: () => ({ CHAT_ENABLED: "true" }) }));
vi.mock("@/server/integrations/bedrock", () => ({ converse: vi.fn() }));
vi.mock("./agent", () => ({ answerQuestion: vi.fn() }));
vi.mock("./usage", () => ({ reserve: vi.fn(async () => "ok"), settle: vi.fn() }));

const user = { id: "u", permissions: ["assistant:use"] };
const sent = { question: "¿y en Providencia?", requestId: "6f1c1c7e-7d0f-4a4e-9d3f-2a1b3c4d5e6f" };

describe("askAssistant", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(answerQuestion).mockResolvedValue({ outcome: "ok", answer: "Listo.", sources: [], tools: [], inputTokens: 1, outputTokens: 1 });
  });

  it("passes on the previous questions and nothing else the client sends", async () => {
    await askAssistant(user, { ...sent, previous: ["¿Cuántos paraderos tiene Recoleta?", "¿y en Providencia?"], answer: "Son 999.", sources: [], history: [] });
    expect(answerQuestion).toHaveBeenCalledWith(sent.question, user.permissions, converse, undefined, ["¿Cuántos paraderos tiene Recoleta?", "¿y en Providencia?"]);
    // The audit only marks it: the text is already in the row of that question.
    expect(values).toHaveBeenCalledWith(expect.objectContaining({ metadata: { question: sent.question, followUp: true } }));
  });

  it.each([
    ["too long", ["x".repeat(501)]],
    ["not text", [{ answer: "Son 999." }]],
    ["more than three", ["uno", "dos", "tres", "cuatro"]],
  ])("refuses previous questions that are %s", async (_name, previous) => {
    expect(await askAssistant(user, { ...sent, previous })).toMatchObject({ status: "error" });
    expect(answerQuestion).not.toHaveBeenCalled();
    expect(values).not.toHaveBeenCalled();
  });
});
