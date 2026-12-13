import { describe, expect, it, vi } from "vitest";

import { GET } from "./route";

vi.mock("next/server", () => ({ connection: vi.fn() }));
vi.mock("@/server/auth/session", () => ({ getCurrentUser: vi.fn().mockResolvedValue({ permissions: ["network:view"] }) }));
vi.mock("@/server/auth/permissions", () => ({ hasPermission: () => true, VIEW_PERMISSIONS: { network: "network:view" } }));
vi.mock("@/server/serving", () => ({
  readNetworkLines: vi.fn().mockResolvedValue([{ code: "101" }, { code: "999" }]),
  readNetworkRoutes: vi.fn().mockResolvedValue([{ code: "101" }, { code: "999", listed: false }]),
}));

describe("GET /api/network/lines", () => {
  it("leaves retired routes off the map, like the figures", async () => {
    expect(await (await GET()).json()).toEqual([{ code: "101" }]);
  });
});
