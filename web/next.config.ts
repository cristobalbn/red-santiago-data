import { config } from "dotenv";
import type { NextConfig } from "next";

// Local development shares the repository-level .env with docker compose.
// In AWS the variables come from the Lambda environment instead.
if (process.env.NODE_ENV !== "production") config({ path: "../.env", quiet: true });

const nextConfig: NextConfig = {
  /* config options here */
  output: "standalone",
  cacheComponents: true,
  devIndicators: false,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
