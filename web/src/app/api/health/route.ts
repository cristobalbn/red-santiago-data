/** Liveness endpoint for the Lambda Web Adapter readiness check (no DB access). */
export function GET() {
  return Response.json({ status: "ok" });
}
