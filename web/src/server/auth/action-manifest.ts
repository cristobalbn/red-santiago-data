import "server-only";

import { readFileSync } from "node:fs";
import { join } from "node:path";

type Manifest = { node: Record<string, { workers: Record<string, unknown> }> };

let cached: Map<string, Set<string>> | undefined;

/** Which pages register each Server Action, from the manifest `next build` writes. */
function readPages(): Map<string, Set<string>> {
  const dev = process.env.NODE_ENV === "development";
  const path = join(/*turbopackIgnore: true*/ process.cwd(), ".next", dev ? "dev/server" : "server", "server-reference-manifest.json");
  const manifest = JSON.parse(readFileSync(path, "utf8")) as Manifest;
  return new Map(Object.entries(manifest.node).map(([id, { workers }]) => [
    id,
    // "app/(platform)/admin/page" -> "/admin"
    new Set(Object.keys(workers).map((worker) => worker.replace(/^app|\/page$|\/\([^/]+\)/g, "") || "/")),
  ]));
}

/**
 * Whether the page registers the action. Next forwards an action posted to another
 * page, and answers differently for a real id than for an invented one.
 */
export function pageHasAction(page: string, id: string): boolean {
  try {
    // In development the manifest grows as pages compile.
    if (!cached || process.env.NODE_ENV === "development") cached = readPages();
  } catch (error) {
    console.error("Could not read the Server Action manifest", error);
    return false;
  }
  return cached.get(id)?.has(page) ?? false;
}
