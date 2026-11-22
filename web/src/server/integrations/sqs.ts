import "server-only";

import { GetQueueAttributesCommand, GetQueueUrlCommand, SQSClient } from "@aws-sdk/client-sqs";

import { env } from "@/server/env";

let client: SQSClient | undefined;
const urls = new Map<string, string>();

function sqs(): SQSClient {
  client ??= new SQSClient({ region: env().AWS_REGION });
  return client;
}

export type QueueDepth = { visible: number; inFlight: number };

export async function getQueueDepth(queueName: string): Promise<QueueDepth> {
  let url = urls.get(queueName);
  if (!url) {
    url = (await sqs().send(new GetQueueUrlCommand({ QueueName: queueName }))).QueueUrl ?? "";
    urls.set(queueName, url);
  }
  const { Attributes: attributes = {} } = await sqs().send(
    new GetQueueAttributesCommand({
      QueueUrl: url,
      AttributeNames: ["ApproximateNumberOfMessages", "ApproximateNumberOfMessagesNotVisible"],
    }),
  );
  return {
    visible: Number(attributes.ApproximateNumberOfMessages ?? 0),
    inFlight: Number(attributes.ApproximateNumberOfMessagesNotVisible ?? 0),
  };
}
