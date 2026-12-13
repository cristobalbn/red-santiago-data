export type AssistantState =
  | { status: "idle" }
  | { status: "error"; question: string; message: string }
  | { status: "ok"; question: string; answer: string; sources: { label: string; href: string }[] };
