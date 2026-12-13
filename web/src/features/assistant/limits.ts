/** Spending and size limits of the assistant (decision 037). Money in millionths of USD. */
export const LIMITS = {
  questionChars: 500,
  previousQuestions: 3,
  toolsPerQuestion: 3,
  toolResultChars: 6000,
  maxOutputTokens: 500,
  questionsPerUserPerDay: 30,
  globalDayMicroUsd: 100_000, // USD 0.10
  globalMonthMicroUsd: 1_000_000, // USD 1.00
  /** Upper bound of one question: two calls of 10,000 input and 500 output tokens. */
  reservedMicroUsd: 1500,
} as const;

/** Nova Lite in us-east-2: USD 0.06 and 0.24 per million input and output tokens. */
export function costMicroUsd(inputTokens: number, outputTokens: number): number {
  return Math.ceil(inputTokens * 0.06 + outputTokens * 0.24);
}
