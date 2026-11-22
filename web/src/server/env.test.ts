import { describe, expect, it } from "vitest";

import { parseEnv } from "./env";

const AUTH = {
  AUTH_ISSUER: "https://cognito-idp.us-east-2.amazonaws.com/us-east-2_x",
  AUTH_DOMAIN: "https://x.auth.us-east-2.amazoncognito.com",
  AUTH_CLIENT_ID: "client",
  AUTH_CLIENT_SECRET: "secret",
  AUTH_SESSION_SECRET: "s".repeat(32),
};

describe("parseEnv", () => {
  it("applies defaults", () => {
    const env = parseEnv({
      DATABASE_URL: "postgresql://u:p@localhost:5432/db",
      DATA_LAKE_BUCKET: "rsd-dev-datalake-1",
      ...AUTH,
    });
    expect(env).toMatchObject({
      AWS_REGION: "us-east-2",
      DB_POOL_MAX: 2,
      APP_URL: "http://localhost:3000",
    });
  });

  it("rejects non-postgres URLs and other regions", () => {
    expect(() => parseEnv({ DATABASE_URL: "mysql://x", DATA_LAKE_BUCKET: "b-1", ...AUTH })).toThrow(/DATABASE_URL/);
    expect(() =>
      parseEnv({ DATABASE_URL: "postgres://x@h/db", DATA_LAKE_BUCKET: "b-1", AWS_REGION: "us-east-1", ...AUTH }),
    ).toThrow(/AWS_REGION/);
  });

  it("requires a long session secret", () => {
    expect(() =>
      parseEnv({ DATABASE_URL: "postgres://x@h/db", DATA_LAKE_BUCKET: "b-1", ...AUTH, AUTH_SESSION_SECRET: "short" }),
    ).toThrow(/AUTH_SESSION_SECRET/);
  });
});
