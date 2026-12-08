import { describe, expect, it } from "vitest";

import { decryptToken, encryptToken } from "./session-token";

const SECRET = "x".repeat(40);
const OTHER = "y".repeat(40);
const session = { userId: "u1", sub: "s1", email: "a@b.cl", name: null, sv: 0 };

describe("session tokens", () => {
  it("round-trips a payload", async () => {
    const token = await encryptToken(session, SECRET, 60);
    await expect(decryptToken(token, SECRET)).resolves.toMatchObject({ userId: "u1", email: "a@b.cl" });
  });

  it("rejects tokens encrypted with another secret, tampered or missing", async () => {
    const token = await encryptToken(session, SECRET, 60);
    await expect(decryptToken(token, OTHER)).resolves.toBeNull();
    await expect(decryptToken(`${token}x`, SECRET)).resolves.toBeNull();
    await expect(decryptToken(undefined, SECRET)).resolves.toBeNull();
  });

  it("rejects expired tokens", async () => {
    const token = await encryptToken(session, SECRET, -10);
    await expect(decryptToken(token, SECRET)).resolves.toBeNull();
  });

  it("refuses short secrets", async () => {
    await expect(encryptToken({}, "short", 60)).rejects.toThrow(/32/);
  });
});
