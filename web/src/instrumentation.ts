/**
 * Runs once per server instance before it accepts requests.
 * In AWS (SSM_PREFIX set): loads secrets from Parameter Store into the
 * environment and applies pending database migrations. Locally it does nothing.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || !process.env.SSM_PREFIX) return;

  const { loadSsmParameters } = await import("@/server/bootstrap/ssm-config");
  await loadSsmParameters(process.env.SSM_PREFIX);

  if (process.env.RUN_MIGRATIONS === "true") {
    const { runMigrations } = await import("@/server/bootstrap/migrate");
    await runMigrations();
  }
}
