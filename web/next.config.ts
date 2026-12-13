import { config } from "dotenv";
import type { NextConfig } from "next";

// Local development shares the repository-level .env with docker compose.
// In AWS the variables come from the Lambda environment instead.
if (process.env.NODE_ENV !== "production") config({ path: "../.env", quiet: true });

// The Content-Security-Policy is set in src/proxy.ts. In AWS, CloudFront serves
// /_next/static/* from S3 and adds its own headers there (decision 038).
const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), geolocation=(), microphone=(), payment=(), usb=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Handled in src/proxy.ts, so that redirect cannot answer without headers or checks.
  skipTrailingSlashRedirect: true,
  // next/image is not used: without the optimizer there is one endpoint less.
  images: { unoptimized: true },
  headers: async () => [{ source: "/:path*", headers: securityHeaders }],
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
