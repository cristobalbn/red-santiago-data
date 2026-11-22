import "server-only";

import { GetObjectCommand, ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";

import { env } from "@/server/env";

let client: S3Client | undefined;

function s3(): S3Client {
  client ??= new S3Client({ region: env().AWS_REGION });
  return client;
}

/** Lists every key under a prefix of the data lake bucket (paginated). */
export async function listKeys(prefix: string): Promise<string[]> {
  const keys: string[] = [];
  let token: string | undefined;
  do {
    const page = await s3().send(
      new ListObjectsV2Command({ Bucket: env().DATA_LAKE_BUCKET, Prefix: prefix, ContinuationToken: token }),
    );
    for (const item of page.Contents ?? []) if (item.Key) keys.push(item.Key);
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
  return keys;
}

export async function getJson(key: string): Promise<unknown> {
  const response = await s3().send(new GetObjectCommand({ Bucket: env().DATA_LAKE_BUCKET, Key: key }));
  const body = await response.Body?.transformToString("utf-8");
  return JSON.parse(body ?? "null");
}


/** Runs `task` over `items` with at most `limit` concurrent promises. */
export async function mapLimit<T, R>(items: T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await task(items[index]);
    }
  });
  await Promise.all(workers);
  return results;
}
