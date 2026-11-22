import { getCurrentUser } from "@/server/auth/session";
import { readNetworkLines } from "@/server/serving";

/** Simplified shapes of every route, loaded by the network map on demand. */
// Taking the request keeps the handler dynamic (it depends on the session cookie).
export async function GET(_request: Request) {
  if (!(await getCurrentUser())) return Response.json({ error: "unauthorized" }, { status: 401 });
  return Response.json(await readNetworkLines(), { headers: { "Cache-Control": "private, max-age=600" } });
}
