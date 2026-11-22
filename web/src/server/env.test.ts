import { describe, expect, it } from "vitest";

import { parseEnv } from "./env";

describe("parseEnv", () => {
  it("applies defaults", () => {
    const env = parseEnv({ DATABASE_URL: "postgresql://u:p@localhost:5432/db" });
    expect(env).toEqual({
      DATABASE_URL: "postgresql://u:p@localhost:5432/db",
      AWS_REGION: "us-east-2",
      DB_POOL_MAX: 2,
    });
  });

  it("rejects non-postgres URLs and other regions", () => {
    expect(() => parseEnv({ DATABASE_URL: "mysql://x" })).toThrow(/DATABASE_URL/);
    expect(() =>
      parseEnv({ DATABASE_URL: "postgres://x@h/db", AWS_REGION: "us-east-1" }),
    ).toThrow(/AWS_REGION/);
  });
});
