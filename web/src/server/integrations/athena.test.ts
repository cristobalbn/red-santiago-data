import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { redactReason } from "./redact-reason";

describe("redactReason", () => {
  it("hides ARNs and account ids but keeps the explanation", () => {
    const reason = redactReason(
      "User: arn:aws:sts::123456789012:assumed-role/rsd-web/x is not authorized on s3://rsd-lake-123456789012/a",
    );
    expect(reason).toBe("User: (recurso AWS) is not authorized on s3://rsd-lake-(cuenta)/a");
  });

  it("leaves SQL errors as they are", () => {
    const reason = "SYNTAX_ERROR: line 1:8: Column 'x' cannot be resolved";
    expect(redactReason(reason)).toBe(reason);
  });
});
