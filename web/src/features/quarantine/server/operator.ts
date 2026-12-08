import "server-only";

import { InvokeCommand, LambdaClient } from "@aws-sdk/client-lambda";
import { z } from "zod";

import { env } from "@/server/env";

import type { decisionInput, loadInput } from "../domain";

type Request = { action: "status" }
  | ({ action: "load"; actor: string } & z.infer<typeof loadInput>)
  | ({ action: "decide"; actor: string } & z.infer<typeof decisionInput>);

const failed = z.object({
  ok: z.literal(false),
  code: z.enum(["busy", "cooldown", "conflict", "not_found", "invalid"]),
  message: z.string(),
});
export const operatorStatus = z.object({ ok: z.literal(true), busy: z.boolean(), nextFullAt: z.string().nullable() });
export const loadResult = z.object({ ok: z.literal(true), loadId: z.string(), runId: z.string().nullable() });
export const decisionResult = z.object({ ok: z.literal(true), published: z.number(), rebuildStarted: z.boolean() });

const loopback = (host: string) => ["localhost", "127.0.0.1", "[::1]"].includes(host);

export function isLocalRuntime() {
  return process.env.NODE_ENV === "development" || loopback(new URL(env().APP_URL).hostname);
}

export function fixtureEndpoint(service: "S3" | "LAMBDA") {
  const endpoint = process.env[`AWS_ENDPOINT_URL_${service}`] ?? process.env.AWS_ENDPOINT_URL;
  return endpoint && loopback(new URL(endpoint).hostname) ? endpoint : undefined;
}

export function operatorAvailable() {
  return Boolean(env().OPERATOR_FUNCTION_NAME && (!isLocalRuntime() || fixtureEndpoint("LAMBDA")));
}

export const UNAVAILABLE = "Operador no disponible.";
export const UNKNOWN_OUTCOME = "El resultado de la operación es desconocido. Revisa el estado antes de volver a intentarlo.";

export class OperatorError extends Error {
  constructor(public readonly code: "unavailable" | "unknown") {
    super(code === "unavailable" ? UNAVAILABLE : UNKNOWN_OUTCOME);
  }
}

let client: LambdaClient | undefined;

export async function invokeOperator<T>(request: Request, schema: z.ZodType<T>) {
  if (!operatorAvailable()) throw new OperatorError("unavailable");
  const { AWS_REGION: region, OPERATOR_FUNCTION_NAME: FunctionName } = env();
  const endpoint = isLocalRuntime() ? fixtureEndpoint("LAMBDA") : undefined;
  client ??= new LambdaClient({
    region,
    maxAttempts: 1,
    ...(endpoint && { endpoint, credentials: { accessKeyId: "fixture", secretAccessKey: "fixture" } }),
  });
  try {
    const response = await client.send(new InvokeCommand({
      FunctionName,
      InvocationType: "RequestResponse",
      Payload: new TextEncoder().encode(JSON.stringify(request)),
    }));
    if (response.FunctionError || !response.Payload) throw new OperatorError("unknown");
    return z.union([schema, failed]).parse(JSON.parse(new TextDecoder().decode(response.Payload)));
  } catch (error) {
    console.error("Operator invocation failed", error instanceof Error ? error.name : "UnknownError");
    throw new OperatorError("unknown");
  }
}
