import { beforeEach, describe, expect, it, vi } from "vitest";

import { EXPORT_PERMISSIONS } from "@/config/access";
import { VIEW_PERMISSIONS } from "@/server/auth/permissions";

import { GET } from "./route";

const { getCurrentUser, readSnapshot, db } = vi.hoisted(() => ({ getCurrentUser: vi.fn(), readSnapshot: vi.fn(), db: vi.fn() }));
vi.mock("next/server", async (importOriginal) => ({ ...await importOriginal<typeof import("next/server")>(), connection: vi.fn() }));
vi.mock("@/server/auth/session", () => ({ getCurrentUser }));
vi.mock("@/features/network/server/queries", () => ({ readConfirmedNetworkSnapshot: readSnapshot }));
vi.mock("@/server/db/client", () => ({ db }));

const call = (query: string) => GET(new Request(`http://localhost/api/network/export${query}`));

describe("CSV export authorization, without the proxy", () => {
  beforeEach(() => vi.clearAllMocks());

  it("answers 401 without a session and reads nothing", async () => {
    getCurrentUser.mockResolvedValue(null);
    const response = await call("?dataset=routes");
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(readSnapshot).not.toHaveBeenCalled();
    expect(db).not.toHaveBeenCalled();
  });

  it.each(Object.entries(EXPORT_PERMISSIONS))("needs the permission of its page for %s", async (dataset, needed) => {
    const others = Object.values(VIEW_PERMISSIONS).filter((permission) => permission !== needed);
    getCurrentUser.mockResolvedValue({ id: "user", permissions: others });
    const response = await call(`?dataset=${dataset}`);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "not_found" });
    expect(readSnapshot).not.toHaveBeenCalled();
    expect(db).not.toHaveBeenCalled();
  });
});
