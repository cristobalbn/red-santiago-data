import "server-only";

import { BedrockRuntimeClient, ConverseCommand, type ConverseCommandInput } from "@aws-sdk/client-bedrock-runtime";
import { NodeHttpHandler } from "@smithy/node-http-handler";

import { env } from "@/server/env";

/** In-region model, no cross-region profile: requests stay in us-east-2 (decision 037). */
export const ASSISTANT_MODEL = "amazon.nova-lite-v1:0";

let client: BedrockRuntimeClient | undefined;

export function converse(input: Omit<ConverseCommandInput, "modelId">) {
  // One attempt: a silent retry could be billed twice against a single reservation.
  // HTTP/1.1 instead of the SDK's default HTTP/2: these calls do not stream, and the test fixtures speak it.
  client ??= new BedrockRuntimeClient({ region: env().AWS_REGION, maxAttempts: 1, requestHandler: new NodeHttpHandler() });
  return client.send(new ConverseCommand({ modelId: ASSISTANT_MODEL, ...input }), { abortSignal: AbortSignal.timeout(10_000) });
}
