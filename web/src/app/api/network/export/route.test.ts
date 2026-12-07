import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ConfirmedNetworkSnapshot } from "@/features/network/server/queries";
import { VIEW_PERMISSIONS } from "@/server/auth/permissions";

import { GET } from "./route";

const { getCurrentUser, readConfirmedNetworkSnapshot, insertValues } = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  readConfirmedNetworkSnapshot: vi.fn(),
  insertValues: vi.fn(),
}));

vi.mock("next/server", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/server")>(),
  connection: vi.fn(),
}));
vi.mock("@/server/auth/session", () => ({ getCurrentUser }));
vi.mock("@/features/network/server/queries", () => ({ readConfirmedNetworkSnapshot }));
vi.mock("@/server/db/client", () => ({
  db: () => ({
    insert: () => ({ values: insertValues }),
  }),
}));

const snapshot: ConfirmedNetworkSnapshot = {
  publishedAt: new Date("2026-12-07T07:30:00Z"),
  isStale: false,
  routes: [
    {
      code: "101",
      operator: "=Redbus Urbano",
      color: "#df152b",
      stops: 4,
      meters: 18_000,
      destinations: [
        { direction: "ida", destination: "Recoleta", meters: 18_000 },
        { direction: "regreso", destination: "+Maipú", meters: 18_000 },
      ],
      comunas: ["Maipú", "Recoleta"],
      validFrom: null,
      firstSeen: null,
      versionCount: 1,
    },
    {
      code: "201",
      operator: "Metbus",
      color: "#0077c8",
      stops: 2,
      meters: 10_000,
      destinations: [{ direction: "ida", destination: "Centro", meters: 10_000 }],
      comunas: ["Santiago"],
      validFrom: null,
      firstSeen: null,
      versionCount: 1,
    },
  ],
  stops: [
    { code: "PA10", name: "@Plaza de Maipú", comuna: "Maipú", axis: "Pajaritos", lon: -70.75, lat: -33.51, routes: ["101"] },
    { code: "PB20", name: "Parque Recoleta", comuna: "Recoleta", axis: "Recoleta", lon: -70.64, lat: -33.41, routes: ["101"] },
  ],
  schedules: [
    { routeCode: "101", direction: "ida", dayType: "weekday", dayTypeRaw: "Laboral", start: "06:00", end: "22:00" },
  ],
};

describe("GET /api/network/export", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    insertValues.mockResolvedValue(undefined);
    readConfirmedNetworkSnapshot.mockResolvedValue(snapshot);
  });

  it("denies unauthenticated requests with 401 and no-store without reading or auditing", async () => {
    getCurrentUser.mockResolvedValueOnce(null);
    const response = await GET(new Request("http://localhost/api/network/export?dataset=routes"));
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(readConfirmedNetworkSnapshot).not.toHaveBeenCalled();
    expect(insertValues).not.toHaveBeenCalled();
  });

  it.each([
    ["overview", VIEW_PERMISSIONS.network],
    ["compare", VIEW_PERMISSIONS.networkCompare],
    ["stops", VIEW_PERMISSIONS.networkStops],
    ["routes", VIEW_PERMISSIONS.networkRoutes],
    ["operators", VIEW_PERMISSIONS.networkOperators],
    ["finder", VIEW_PERMISSIONS.routes],
  ])("exports %s only with the permission of its page", async (dataset, permission) => {
    const request = () => new Request(`http://localhost/api/network/export?dataset=${dataset}`);
    const others = Object.values(VIEW_PERMISSIONS).filter((code) => code !== permission);

    getCurrentUser.mockResolvedValueOnce({ id: "u1", permissions: others });
    expect((await GET(request())).status).toBe(403);
    expect(readConfirmedNetworkSnapshot).not.toHaveBeenCalled();

    getCurrentUser.mockResolvedValueOnce({ id: "u1", permissions: [permission] });
    expect((await GET(request())).status).toBe(200);
  });

  it("denies users without network:view (even with routes:view) with 403 and no-store", async () => {
    getCurrentUser.mockResolvedValueOnce({ id: "u1", permissions: [VIEW_PERMISSIONS.routes] });
    const response = await GET(new Request("http://localhost/api/network/export?dataset=routes"));
    expect(response.status).toBe(403);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(readConfirmedNetworkSnapshot).not.toHaveBeenCalled();
    expect(insertValues).not.toHaveBeenCalled();
  });

  it("exports filtered CSV neutralized against formula injection, with no-store and audit_logs entry", async () => {
    getCurrentUser.mockResolvedValueOnce({ id: "u1", permissions: [VIEW_PERMISSIONS.networkRoutes] });
    const response = await GET(
      new Request("http://localhost/api/network/export?dataset=routes&comuna=Recoleta"),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/csv");
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("content-disposition")).toContain("red-santiago-recorridos.csv");

    const body = await response.text();
    expect(body).toContain("\"'=Redbus Urbano\"");
    expect(body).toContain("\"'+Maipú\"");
    expect(body).not.toContain("Metbus");

    expect(insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "u1",
        action: "network.export_csv",
        entity: "network_export",
        entityId: "routes",
        metadata: expect.objectContaining({
          dataset: "routes",
          comuna: "Recoleta",
          operator: null,
          rowCount: 1,
          publishedAt: "2026-12-07T07:30:00.000Z",
        }),
      }),
    );
  });

  it("exports comparison CSV and neutralizes stop names starting with formula triggers", async () => {
    getCurrentUser.mockResolvedValue({
      id: "u1",
      permissions: [VIEW_PERMISSIONS.networkStops, VIEW_PERMISSIONS.networkCompare],
    });

    const stopsRes = await GET(new Request("http://localhost/api/network/export?dataset=stops&comuna=Maip%C3%BA"));
    expect(stopsRes.status).toBe(200);
    expect(await stopsRes.text()).toContain("\"'@Plaza de Maipú\"");

    const compareRes = await GET(
      new Request("http://localhost/api/network/export?dataset=compare&mode=comunas&a=Maip%C3%BA&b=Recoleta"),
    );
    expect(compareRes.status).toBe(200);
    const compareCsv = await compareRes.text();
    expect(compareCsv).toContain('"Maipú";"Recoleta"');
    expect(compareCsv).toContain('"Recorridos que pasan"');
  });

  it("returns 404 without auditing when stops data is unavailable", async () => {
    getCurrentUser.mockResolvedValueOnce({ id: "u1", permissions: [VIEW_PERMISSIONS.networkStops] });
    readConfirmedNetworkSnapshot.mockResolvedValueOnce({ ...snapshot, stops: null });
    const response = await GET(new Request("http://localhost/api/network/export?dataset=stops"));
    expect(response.status).toBe(404);
    expect(insertValues).not.toHaveBeenCalled();
  });
});
