import "server-only";

import { GetObjectCommand, ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";

import { gunzipSync } from "node:zlib";

import { env } from "@/server/env";

let client: S3Client | undefined;

function s3(): S3Client {
  client ??= new S3Client({ region: env().AWS_REGION });
  return client;
}

export type ObjectInfo = { key: string; lastModified: Date | undefined };

/** Lists every object under a prefix of the data lake bucket (paginated). */
export async function listObjects(prefix: string): Promise<ObjectInfo[]> {
  const objects: ObjectInfo[] = [];
  let token: string | undefined;
  do {
    const page = await s3().send(
      new ListObjectsV2Command({ Bucket: env().DATA_LAKE_BUCKET, Prefix: prefix, ContinuationToken: token }),
    );
    for (const item of page.Contents ?? []) {
      if (item.Key) objects.push({ key: item.Key, lastModified: item.LastModified });
    }
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
  return objects;
}

export async function getText(key: string): Promise<string> {
  const response = await s3().send(new GetObjectCommand({ Bucket: env().DATA_LAKE_BUCKET, Key: key }));
  return (await response.Body?.transformToString("utf-8")) ?? "";
}

export async function getJson(key: string): Promise<unknown> {
  return JSON.parse((await getText(key)) || "null");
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

type CacheEntry = { value: unknown; etag: string | undefined; checkedAt: number };
const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<unknown>>();

/**
 * Reads a JSON object from the data lake with an in-memory cache. Within `ttlMs`
 * the cached value is returned as is; after that the object is revalidated with
 * its ETag, so it is only downloaded again when the pipeline rewrote it.
 * Returns null when the object does not exist.
 */
export async function getCachedJson<T>(key: string, ttlMs = 5 * 60_000): Promise<T | null> {
  const cached = cache.get(key);
  if (cached && Date.now() - cached.checkedAt < ttlMs) return cached.value as T;
  const pending = inflight.get(key);
  if (pending) return pending as Promise<T | null>;

  const load = (async () => {
    try {
      const response = await s3().send(
        new GetObjectCommand({ Bucket: env().DATA_LAKE_BUCKET, Key: key, IfNoneMatch: cached?.etag }),
      );
      // The publisher stores serving files gzip-compressed (Content-Encoding: gzip).
      const bytes = (await response.Body?.transformToByteArray()) ?? new Uint8Array();
      const text = new TextDecoder().decode(response.ContentEncoding === "gzip" ? gunzipSync(bytes) : bytes);
      const value = JSON.parse(text || "null");
      cache.set(key, { value, etag: response.ETag, checkedAt: Date.now() });
      return value as T;
    } catch (error) {
      const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
      if (status === 304 && cached) {
        cached.checkedAt = Date.now();
        return cached.value as T;
      }
      if (status === 404 || (error as { name?: string }).name === "NoSuchKey") {
        cache.delete(key);
        return null;
      }
      throw error;
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, load);
  return load;
}
