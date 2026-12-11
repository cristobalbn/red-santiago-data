import "server-only";

/** AWS reasons can contain resource ARNs and account IDs. */
export function redactReason(reason: string): string {
  return reason.replace(/arn:aws[\w-]*:[^\s"',)\]]+/g, "(recurso AWS)").replace(/(?<!\d)\d{12}(?!\d)/g, "(cuenta)");
}
