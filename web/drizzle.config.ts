import { config } from "dotenv";
import { defineConfig } from "drizzle-kit";

// Local development reads the repository-level .env (same as docker compose).
config({ path: "../.env" });

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/server/db/schema.ts",
  out: "./src/server/db/migrations",
  dbCredentials: { url: process.env.DATABASE_URL ?? "" },
  strict: true,
  verbose: true,
});
