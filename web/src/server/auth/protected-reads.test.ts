import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET as getNetworkLines } from "@/app/api/network/lines/route";
import { GET as getNetworkStop } from "@/app/api/network/stops/[code]/route";
import { getDataset, getDatasetQuality, listDatasets } from "@/features/catalog/server/queries";
import { getMonitoringSnapshot } from "@/features/monitoring/server/queries";
import {
  getNetworkComparison,
  getNetworkOverview,
  getRouteDetail,
  getStopDetail,
  getStopPage,
  listNetworkRoutes,
  listOperatorsForAnalysis,
  listScheduleWindows,
  listStopsForAnalysis,
} from "@/features/network/server/queries";
import { getOverviewStats } from "@/features/overview/server/queries";
import { getPlatformHealth } from "@/features/monitoring/server/health";
import { getPipelineOperations } from "@/features/pipelines/server/operations";
import { listRecentRuns } from "@/features/pipelines/server/queries";
import { getLatestQuality, getQualityReport } from "@/features/quality/server/queries";
import { getCaseDetail, getLoadHistory, getOperatorStatus, getQuarantine } from "@/features/quarantine/server/queries";
import { listSourcesOverview } from "@/features/sources/server/queries";
import { PERMISSIONS, VIEW_PERMISSIONS, type Permission } from "@/server/auth/permissions";

const { getCachedJson, invokeOperator } = vi.hoisted(() => ({ getCachedJson: vi.fn(), invokeOperator: vi.fn() }));
vi.mock("@/server/integrations/s3", () => ({ getCachedJson }));
vi.mock("@/features/quarantine/server/operator", () => ({ invokeOperator, operatorAvailable: () => true }));

const {
  getCurrentUser,
  requireView,
  getJobRuns,
  getQueueDepth,
  getTable,
  getTables,
  readNetworkLines,
  readNetworkMeta,
  readNetworkRoutes,
  readNetworkRoutesDocument,
  readNetworkSchedules,
  readNetworkSchedulesDocument,
  readNetworkStops,
  readNetworkStopsDocument,
  readQualityDocuments,
  readRouteDetail,
  readRuns,
  readRunsSnapshot,
} = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  requireView: vi.fn(),
  getJobRuns: vi.fn(),
  getQueueDepth: vi.fn(),
  getTable: vi.fn(),
  getTables: vi.fn(),
  readNetworkLines: vi.fn(),
  readNetworkMeta: vi.fn(),
  readNetworkRoutes: vi.fn(),
  readNetworkRoutesDocument: vi.fn(),
  readNetworkSchedules: vi.fn(),
  readNetworkSchedulesDocument: vi.fn(),
  readNetworkStops: vi.fn(),
  readNetworkStopsDocument: vi.fn(),
  readQualityDocuments: vi.fn(),
  readRouteDetail: vi.fn(),
  readRuns: vi.fn(),
  readRunsSnapshot: vi.fn(),
}));

vi.mock("next/server", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/server")>(),
  connection: vi.fn(),
}));
vi.mock("@/server/auth/session", () => ({ getCurrentUser, requireView }));
vi.mock("@/server/integrations/glue", () => ({ getJobRuns, getTable, getTables }));
vi.mock("@/server/integrations/sqs", () => ({ getQueueDepth }));
vi.mock("@/server/serving", () => ({
  readNetworkLines,
  readNetworkMeta,
  readNetworkRoutes,
  readNetworkRoutesDocument,
  readNetworkSchedules,
  readNetworkSchedulesDocument,
  readNetworkStops,
  readNetworkStopsDocument,
  readQualityDocuments,
  readRouteDetail,
  readRuns,
  readRunsSnapshot,
}));

const backingReads = [
  getCachedJson,
  invokeOperator,
  getJobRuns,
  getQueueDepth,
  getTable,
  getTables,
  readNetworkLines,
  readNetworkMeta,
  readNetworkRoutes,
  readNetworkRoutesDocument,
  readNetworkSchedules,
  readNetworkSchedulesDocument,
  readNetworkStops,
  readNetworkStopsDocument,
  readQualityDocuments,
  readRouteDetail,
  readRuns,
  readRunsSnapshot,
];

describe("view-scoped read authorization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each<[string, Permission | readonly Permission[], () => Promise<unknown>]>([
    ["network overview", VIEW_PERMISSIONS.network, getNetworkOverview],
    ["network stops analysis", VIEW_PERMISSIONS.networkStops, listStopsForAnalysis],
    ["network operators analysis", VIEW_PERMISSIONS.networkOperators, listOperatorsForAnalysis],
    ["network schedule windows", VIEW_PERMISSIONS.networkTimes, listScheduleWindows],
    ["network routes analysis", VIEW_PERMISSIONS.networkRoutes, () => listNetworkRoutes(VIEW_PERMISSIONS.networkRoutes)],
    ["network comparison", VIEW_PERMISSIONS.networkCompare, () => getNetworkComparison({ mode: "comunas" })],
    ["routes list", VIEW_PERMISSIONS.routes, () => listNetworkRoutes()],
    ["route detail", VIEW_PERMISSIONS.routes, () => getRouteDetail("101")],
    ["stop popup detail", [VIEW_PERMISSIONS.network, VIEW_PERMISSIONS.routes], () => getStopDetail("PB20")],
    ["stop page", [VIEW_PERMISSIONS.network, VIEW_PERMISSIONS.routes], () => getStopPage("PB20")],
    ["catalog list", VIEW_PERMISSIONS.catalog, listDatasets],
    ["catalog detail", VIEW_PERMISSIONS.catalog, () => getDataset("rsd_dev_gold", "dim_route")],
    ["overview stats", VIEW_PERMISSIONS.overview, getOverviewStats],
    ["pipeline runs", VIEW_PERMISSIONS.pipelines, () => listRecentRuns()],
    ["monitoring runs", VIEW_PERMISSIONS.monitoring, () => listRecentRuns(30, VIEW_PERMISSIONS.monitoring)],
    ["monitoring snapshot", VIEW_PERMISSIONS.monitoring, getMonitoringSnapshot],
    ["sources overview", VIEW_PERMISSIONS.sources, listSourcesOverview],
    ["quality summary", VIEW_PERMISSIONS.quality, getLatestQuality],
    ["quality report", VIEW_PERMISSIONS.quality, () => getQualityReport()],
    ["dataset quality", VIEW_PERMISSIONS.catalog, () => getDatasetQuality("rsd_dev_gold", "dim_route")],
    ["pipeline operations", VIEW_PERMISSIONS.pipelines, getPipelineOperations],
    ["platform health", VIEW_PERMISSIONS.monitoring, getPlatformHealth],
    ["quarantine index", PERMISSIONS.reviewQuarantine, getQuarantine],
    ["quarantine detail", PERMISSIONS.reviewQuarantine, () => getCaseDetail("route-101")],
    ["load history", PERMISSIONS.runLoads, getLoadHistory],
    ["load operator status", PERMISSIONS.runLoads, () => getOperatorStatus(PERMISSIONS.runLoads)],
    ["quarantine operator status", PERMISSIONS.reviewQuarantine, () => getOperatorStatus(PERMISSIONS.reviewQuarantine)],
  ])("%s awaits %s before reading data", async (_name, expectedPermission, read) => {
    const authorization = Promise.withResolvers<void>();
    const denied = new Error("View permission denied");
    requireView.mockReturnValueOnce(authorization.promise);

    const result = expect(read()).rejects.toBe(denied);
    expect(requireView).toHaveBeenCalledExactlyOnceWith(expectedPermission);
    for (const fn of backingReads) expect(fn).not.toHaveBeenCalled();

    authorization.reject(denied);
    await result;
    for (const fn of backingReads) expect(fn).not.toHaveBeenCalled();
  });

  it("enforces network:view on /api/network/lines before reading shapes", async () => {
    getCurrentUser.mockResolvedValueOnce(null);
    const unauthenticated = await getNetworkLines();
    expect(unauthenticated.status).toBe(401);
    expect(await unauthenticated.json()).toEqual({ error: "unauthorized" });
    expect(readNetworkLines).not.toHaveBeenCalled();

    getCurrentUser.mockResolvedValueOnce({ permissions: [VIEW_PERMISSIONS.routes] });
    const forbidden = await getNetworkLines();
    expect(forbidden.status).toBe(404);
    expect(await forbidden.json()).toEqual({ error: "not_found" });
    expect(forbidden.headers.get("cache-control")).toContain("no-store");
    expect(readNetworkLines).not.toHaveBeenCalled();

    readNetworkLines.mockResolvedValueOnce([{ code: "101" }]);
    readNetworkRoutes.mockResolvedValueOnce([]);
    getCurrentUser.mockResolvedValueOnce({ permissions: [VIEW_PERMISSIONS.network] });
    const allowed = await getNetworkLines();
    expect(allowed.status).toBe(200);
    expect(await allowed.json()).toEqual([{ code: "101" }]);
  });

  it("allows /api/network/stops/[code] with network:view or routes:view and forbids other roles", async () => {
    const call = () => getNetworkStop(new Request("http://localhost/api/network/stops/PB20"), {
      params: Promise.resolve({ code: "PB20" }),
    });

    getCurrentUser.mockResolvedValueOnce({ permissions: [VIEW_PERMISSIONS.catalog] });
    const forbidden = await call();
    expect(forbidden.status).toBe(404);
    expect(await forbidden.json()).toEqual({ error: "not_found" });
    expect(readNetworkStops).not.toHaveBeenCalled();

    for (const permission of [VIEW_PERMISSIONS.network, VIEW_PERMISSIONS.routes]) {
      getCurrentUser.mockResolvedValueOnce({ permissions: [permission] });
      requireView.mockResolvedValueOnce({ permissions: [permission] });
      readNetworkStops.mockResolvedValueOnce([{
        code: "PB20", name: "Parque Recoleta", comuna: "Recoleta", axis: "Recoleta", lon: -70.64, lat: -33.41, routes: ["101"],
      }]);
      readNetworkRoutes.mockResolvedValueOnce([{
        code: "101", color: "#df152b", destinations: [{ direction: "ida", destination: "Recoleta", meters: 1000 }],
      }]);
      const allowed = await call();
      expect(allowed.status).toBe(200);
      expect(await allowed.json()).toMatchObject({ code: "PB20", name: "Parque Recoleta" });
    }
  });
});
