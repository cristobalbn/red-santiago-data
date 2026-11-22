import { describe, expect, it } from "vitest";

import { glueRunCostUsd, toGlueRunView } from "./domain";

describe("glueRunCostUsd", () => {
  it("prices Flex runs at USD 0.29 per DPU-hour", () => {
    expect(glueRunCostUsd(3600, "FLEX")).toBeCloseTo(0.29);
  });
  it("prices standard runs at USD 0.44 per DPU-hour", () => {
    expect(glueRunCostUsd(3600, "STANDARD")).toBeCloseTo(0.44);
    expect(glueRunCostUsd(3600, undefined)).toBeCloseTo(0.44);
  });
});

describe("toGlueRunView", () => {
  it("maps a real job run (195 s, 2 DPU, Flex)", () => {
    const view = toGlueRunView({
      Id: "jr_1",
      JobRunState: "SUCCEEDED",
      ExecutionTime: 195,
      DPUSeconds: 390,
      ExecutionClass: "FLEX",
    });
    expect(view).toMatchObject({ id: "jr_1", state: "SUCCEEDED", executionSeconds: 195, error: null });
    expect(view.costUsd).toBeCloseTo(0.0314, 3);
  });
});
