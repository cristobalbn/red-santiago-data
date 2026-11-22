import { describe, expect, it } from "vitest";

import { parseEnv } from "./env";

describe("parseEnv", () => {
  it("applies defaults", () => {
    const env = parseEnv({
      DATABASE_URL: "postgresql://u:p@localhost:5432/db",
      DATA_LAKE_BUCKET: "rsd-dev-datalake-1",
    });
    expect(env).toEqual({
      DATABASE_URL: "postgresql://u:p@localhost:5432/db",
      AWS_REGION: "us-east-2",
      DATA_LAKE_BUCKET: "rsd-dev-datalake-1",
      DB_POOL_MAX: 2,
    });
  });

  it("rejects non-postgres URLs and other regions", () => {
    expect(() => parseEnv({ DATABASE_URL: "mysql://x", DATA_LAKE_BUCKET: "b-1" })).toThrow(/DATABASE_URL/);
    expect(() =>
      parseEnv({ DATABASE_URL: "postgres://x@h/db", DATA_LAKE_BUCKET: "b-1", AWS_REGION: "us-east-1" }),
    ).toThrow(/AWS_REGION/);
  });
});
