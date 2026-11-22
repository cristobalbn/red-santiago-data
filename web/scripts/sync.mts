/**
 * Imports pipeline runs and data-quality results from the data lake into
 * PostgreSQL from the CLI (same logic as the "Sincronizar datos" button).
 *
 *   npm run sync
 */
import { config } from "dotenv";

config({ path: "../.env", quiet: true });

const { syncAll } = await import("@/features/sync/server/sync-all");
const { runs, quality } = await syncAll();
console.log(`runs: imported=${runs.imported} updated=${runs.updated} skipped=${runs.skipped}`);
console.log(`quality: invocations=${quality.invocations} rows=${quality.rows}`);
process.exit(0);
