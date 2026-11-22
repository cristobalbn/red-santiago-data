import { describe, expect, it } from "vitest";

import { safeReturnTo } from "./oidc";

describe("safeReturnTo", () => {
  it.each([
    ["/pipelines", "/pipelines"],
    ["/catalog/rsd_dev_gold/dim_route?x=1", "/catalog/rsd_dev_gold/dim_route?x=1"],
    [null, "/"],
    ["", "/"],
    ["https://evil.example", "/"],
    ["//evil.example", "/"],
    ["/\\evil.example", "/"],
  ])("%s -> %s", (input, expected) => {
    expect(safeReturnTo(input)).toBe(expected);
  });
});
