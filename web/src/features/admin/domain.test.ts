import { describe, expect, it } from "vitest";

import { activeChangeSchema, inviteSchema, selfChangeError } from "./domain";

describe("inviteSchema", () => {
  it("normalizes the email and accepts known roles", () => {
    expect(inviteSchema.parse({ email: "  Ana@Example.COM ", role: "analyst" })).toEqual({
      email: "ana@example.com",
      role: "analyst",
    });
  });

  it("rejects invalid emails and unknown roles", () => {
    expect(inviteSchema.safeParse({ email: "nope", role: "viewer" }).success).toBe(false);
    expect(inviteSchema.safeParse({ email: "a@b.cl", role: "superuser" }).success).toBe(false);
  });
});

describe("activeChangeSchema", () => {
  it("parses the form value", () => {
    const id = "6f1d0a6e-2d5c-4c7a-9a3e-1b2c3d4e5f60";
    expect(activeChangeSchema.parse({ userId: id, active: "false" })).toEqual({ userId: id, active: false });
  });
});

describe("selfChangeError", () => {
  it("allows changes to other users", () => {
    expect(selfChangeError("a", "b", { role: "viewer", active: false })).toBeNull();
  });

  it("blocks self-demotion and self-deactivation", () => {
    expect(selfChangeError("a", "a", { role: "viewer" })).toMatch(/rol/);
    expect(selfChangeError("a", "a", { active: false })).toMatch(/desactivar/);
    expect(selfChangeError("a", "a", { role: "admin" })).toBeNull();
  });
});
