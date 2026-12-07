import { expect, test } from "vitest";
import { vi } from "vitest";

import { VIEW_PERMISSIONS } from "./permissions";

const { cookies, decryptToken, loadUser, notFound, redirect } = vi.hoisted(() => ({
  cookies: vi.fn(),
  decryptToken: vi.fn(),
  loadUser: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  redirect: vi.fn((target: string) => {
    throw new Error(`NEXT_REDIRECT:${target}`);
  }),
}));

vi.mock("next/headers", () => ({ cookies }));
vi.mock("next/navigation", () => ({ notFound, redirect }));
vi.mock("@/server/env", () => ({
  env: () => ({ APP_URL: "http://localhost", AUTH_SESSION_SECRET: "secret" }),
}));
vi.mock("./session-token", async (importOriginal) => ({
  ...await importOriginal<typeof import("./session-token")>(),
  decryptToken,
}));
vi.mock("./users", () => ({ loadUser }));

import { requireView } from "./session";

test("requireView redirects unauthenticated callers, rejects missing views with notFound, and allows matching views", async () => {
  cookies.mockResolvedValue({ get: () => ({ value: "cookie" }) });

  decryptToken.mockResolvedValueOnce(null);
  await expect(requireView(VIEW_PERMISSIONS.catalog)).rejects.toThrow("NEXT_REDIRECT:/api/auth/login");

  decryptToken.mockResolvedValue({ userId: "u1" });
  loadUser.mockResolvedValueOnce({
    id: "u1",
    email: "u1@example.test",
    displayName: null,
    isActive: true,
    roles: ["custom"],
    permissions: [VIEW_PERMISSIONS.overview],
  });
  await expect(requireView(VIEW_PERMISSIONS.catalog)).rejects.toThrow("NEXT_NOT_FOUND");

  const routesOnlyUser = {
    id: "u2",
    email: "u2@example.test",
    displayName: null,
    isActive: true,
    roles: ["routes_only"],
    permissions: [VIEW_PERMISSIONS.routes],
  };
  loadUser.mockResolvedValueOnce(routesOnlyUser);
  await expect(requireView([VIEW_PERMISSIONS.network, VIEW_PERMISSIONS.routes])).resolves.toEqual(routesOnlyUser);
});
