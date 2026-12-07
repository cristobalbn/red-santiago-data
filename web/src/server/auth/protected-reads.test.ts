import { beforeEach, describe, expect, it, vi } from "vitest";

import { getDataset, listDatasets } from "@/features/catalog/server/queries";
import { getLatestQuality, getQualityTrend } from "@/features/quality/server/queries";

const { requireUser, getTable, getTables, readQualityDocuments } = vi.hoisted(() => ({
  requireUser: vi.fn(),
  getTable: vi.fn(),
  getTables: vi.fn(),
  readQualityDocuments: vi.fn(),
}));

vi.mock("@/server/auth/session", () => ({ requireUser }));
vi.mock("@/server/integrations/glue", () => ({ getTable, getTables }));
vi.mock("@/server/serving", () => ({ readQualityDocuments }));

describe("catalog and quality read authorization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    ["catalog list", listDatasets],
    ["catalog detail", () => getDataset("rsd_dev_gold", "dim_route")],
    ["quality summary", getLatestQuality],
    ["quality trend", getQualityTrend],
  ] as const)("%s awaits authorization before reading data", async (_name, read) => {
    const authorization = Promise.withResolvers<void>();
    const denied = new Error("Authentication required");
    requireUser.mockReturnValueOnce(authorization.promise);

    const result = expect(read()).rejects.toBe(denied);
    expect(requireUser).toHaveBeenCalled();
    expect(getTable).not.toHaveBeenCalled();
    expect(getTables).not.toHaveBeenCalled();
    expect(readQualityDocuments).not.toHaveBeenCalled();

    authorization.reject(denied);
    await result;
    expect(getTable).not.toHaveBeenCalled();
    expect(getTables).not.toHaveBeenCalled();
    expect(readQualityDocuments).not.toHaveBeenCalled();
  });
});
