import { afterEach, describe, expect, it, vi } from "vitest";

import { decryptToken, encryptToken, refreshSessionToken, SESSION_IDLE_SECONDS, SESSION_TTL_SECONDS } from "./session-token";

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

describe("idle timeout", () => {
  afterEach(() => vi.useRealTimers());

  const data = { userId: "u", sub: "s", email: "a@example.test", name: null, sv: 0 };
  const after = (seconds: number) => vi.setSystemTime(Date.now() + seconds * 1000);

  async function signIn() {
    vi.useFakeTimers({ now: new Date("2026-12-13T12:00:00Z"), toFake: ["Date"] });
    return encryptToken(data, SECRET, SESSION_IDLE_SECONDS);
  }

  it("leaves a fresh cookie alone", async () => {
    const token = await signIn();
    after(60);
    expect(await refreshSessionToken(token, SECRET)).toBeNull();
  });

  it("renews a used session and keeps the time of the sign-in", async () => {
    const token = await signIn();
    const loginAt = Math.floor(Date.now() / 1000);
    after(20 * 60);
    const renewed = (await refreshSessionToken(token, SECRET))!;
    expect(renewed.maxAge).toBe(SESSION_IDLE_SECONDS);
    after(20 * 60);
    expect(await decryptToken(renewed.token, SECRET)).toMatchObject({ ...data, loginAt });
  });

  it("ends a session left without requests", async () => {
    const token = await signIn();
    after(SESSION_IDLE_SECONDS + 1);
    expect(await decryptToken(token, SECRET)).toBeNull();
    expect(await refreshSessionToken(token, SECRET)).toBeNull();
  });

  it("never outlives the absolute limit, however busy", async () => {
    let token = await signIn();
    for (let elapsed = 0; elapsed < SESSION_TTL_SECONDS - 20 * 60; elapsed += 20 * 60) {
      after(20 * 60);
      token = (await refreshSessionToken(token, SECRET))?.token ?? token;
    }
    after(20 * 60 + 1);
    expect(await decryptToken(token, SECRET)).toBeNull();
  });
});
