/**
 * Imports pipeline runs from the data lake into PostgreSQL from the CLI
 * (same logic as the "Sincronizar ejecuciones" button).
 *
 *   npm run sync:runs
 */
import { config } from "dotenv";

config({ path: "../.env", quiet: true });

const { syncRuns } = await import("@/features/pipelines/server/sync-runs");
const summary = await syncRuns();
console.log(`imported=${summary.imported} updated=${summary.updated} skipped=${summary.skipped}`);
process.exit(0);
