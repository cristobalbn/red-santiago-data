import { getStopDetail } from "@/features/network/server/queries";
import { getCurrentUser } from "@/server/auth/session";

const headers = { "Cache-Control": "private, no-store" };

/** Stop details for the map popups: name, comuna and every route that serves it. */
export async function GET(_request: Request, { params }: RouteContext<"/api/network/stops/[code]">) {
  if (!(await getCurrentUser())) return Response.json({ error: "unauthorized" }, { status: 401, headers });
  const { code } = await params;
  const stop = await getStopDetail(code);
  if (!stop) return Response.json({ error: "not_found" }, { status: 404, headers });
  return Response.json(stop, { headers });
}
