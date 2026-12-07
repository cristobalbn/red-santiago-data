import { connection } from "next/server";

import { getCurrentUser } from "@/server/auth/session";
import { readNetworkLines } from "@/server/serving";

const headers = { "Cache-Control": "private, no-store" };

/** Simplified shapes of every route, loaded by the network map on demand. */
export async function GET() {
  await connection(); // per-request: it depends on the session cookie
  if (!(await getCurrentUser())) return Response.json({ error: "unauthorized" }, { status: 401, headers });
  return Response.json(await readNetworkLines(), { headers });
}
