/**
 * Reads the audit trail of one user's activation changes.
 *
 * An operation is identified by the audit id of its intent. Intents of a user
 * are written under its row lock, so their ids follow the order they happened.
 * Every Cognito outcome points back to its operation in `metadata.operation`.
 */

export type ActivationStep = { id: number; action: string; metadata: unknown };

export const ACTIVATION_ACTIONS = [
  "admin.user_disabled",
  "admin.cognito_disabled",
  "admin.cognito_disable_failed",
  "admin.user_enable_requested",
  "admin.cognito_enabled",
  "admin.cognito_enable_failed",
  "admin.user_enabled",
];

type Operation = { id: number; enables: boolean; recordedAfterCognito: boolean };

const meta = (step: ActivationStep) => (step.metadata ?? {}) as { cognito?: string; operation?: number };

/** Oldest first. */
function operations(steps: ActivationStep[]): Operation[] {
  return steps
    .flatMap((step): Operation[] => {
      const { cognito, operation } = meta(step);
      const operationOf = (enables: boolean, recordedAfterCognito = false) =>
        [{ id: step.id, enables, recordedAfterCognito }];
      if (step.action === "admin.user_enable_requested") return operationOf(true);
      // Records without these fields predate the tracking: written once Cognito had answered.
      if (step.action === "admin.user_disabled") return operationOf(false, cognito !== "pending");
      if (step.action === "admin.user_enabled" && operation === undefined) return operationOf(true, true);
      return [];
    })
    .sort((a, b) => a.id - b.id);
}

export function currentOperationId(steps: ActivationStep[]): number | null {
  return operations(steps).at(-1)?.id ?? null;
}

/**
 * Whether the trail proves that Cognito matches the local state. It does only if
 * the current operation has its own confirmation and every earlier operation in
 * the opposite direction had returned before it began; otherwise that older call
 * may have reached Cognito last. Anything else is unknown.
 */
export function isCognitoConfirmed(steps: ActivationStep[], isActive: boolean): boolean {
  const all = operations(steps);
  const current = all.at(-1);
  if (!current) return true; // never activated or deactivated: nothing to reconcile
  if (current.enables !== isActive) return false;

  const confirmation = current.enables ? "admin.user_enabled" : "admin.cognito_disabled";
  const confirmed = current.recordedAfterCognito
    || steps.some((step) => step.action === confirmation && meta(step).operation === current.id);
  return confirmed && all
    .filter((older) => older.enables !== current.enables && !older.recordedAfterCognito)
    .every((older) => steps.some((step) => meta(step).operation === older.id && step.id < current.id));
}
