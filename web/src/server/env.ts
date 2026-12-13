import "server-only";

import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  AWS_REGION: z.literal("us-east-2").default("us-east-2"),
  DATA_LAKE_BUCKET: z.string().regex(/^[a-z0-9.-]{3,63}$/),
  OPERATOR_FUNCTION_NAME: z.preprocess((value) => value === "" ? undefined : value, z.string().trim().min(1).optional()),
  /** Kill switch of the assistant (decision 037). */
  CHAT_ENABLED: z.enum(["true", "false"]).default("false"),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(10).default(2),
  APP_URL: z.url().default("http://localhost:3000"),
  AUTH_ISSUER: z.url(),
  AUTH_DOMAIN: z.url(),
  AUTH_CLIENT_ID: z.string().min(1),
  AUTH_CLIENT_SECRET: z.string().min(1),
  AUTH_SESSION_SECRET: z.string().min(32),
  BOOTSTRAP_ADMIN_EMAIL: z.email().optional(),
});

export type ServerEnv = z.infer<typeof schema>;

export function parseEnv(source: Record<string, string | undefined>): ServerEnv {
  const result = schema.safeParse(source);
  if (!result.success) {
    const issues = result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
    throw new Error(`Invalid server environment:\n${issues.join("\n")}`);
  }
  return result.data;
}

let cached: ServerEnv | undefined;

/** Validated server-side environment (lazy so builds don't require secrets). */
export function env(): ServerEnv {
  cached ??= parseEnv(process.env);
  return cached;
}
