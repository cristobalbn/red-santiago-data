import { describe, expect, it } from "vitest";

import { compareDirection, decisionInput, loadInput, parseRouteCodes, type Direction } from "./domain";

describe("operator input", () => {
  it("parses 1–20 route codes and strips codes from other load types", () => {
    const reason = "Validar desvíos";
    expect(parseRouteCodes(" 101, B08\n210v ")).toEqual(["101", "B08", "210v"]);
    const valid = [...Array(20)].map((_, index) => String(index));
    expect(loadInput.safeParse({ type: "routes", codes: valid, reason }).success).toBe(true);
    for (const codes of [[], ["../101"], [...valid, "21"]]) {
      expect(loadInput.safeParse({ type: "routes", codes, reason }).success).toBe(false);
    }
    expect(loadInput.parse({ type: "full", codes: ["101"], reason })).toEqual({ type: "full", reason });
  });

  it("requires a reason and rejects IDs that cannot name quarantine objects", () => {
    const valid = { caseId: "route-B08", revision: "fixture-revision", decision: "reject", reason: " Datos incompletos " };
    expect(decisionInput.parse(valid).reason).toBe("Datos incompletos");
    expect(decisionInput.safeParse({ ...valid, caseId: "../B08" }).success).toBe(false);
    expect(decisionInput.safeParse({ ...valid, reason: "   " }).success).toBe(false);
  });
});

it("reports changed rows and repeated stops on either side of a comparison", () => {
  const stop = { code: "PB1", name: null, lat: null, lon: null };
  const oldSchedule = { dayType: "Sábado", start: "05:30", end: "23:30" };
  const newSchedule = { ...oldSchedule, end: "23:50" };
  const before: Direction = { direction: "ida", destination: null, stops: [stop, stop], path: [], schedules: [oldSchedule] };
  const after = { ...before, stops: [stop], schedules: [newSchedule] };
  expect(compareDirection(before, after)).toEqual({
    stops: { removed: [stop], added: [] },
    schedules: { removed: [oldSchedule], added: [newSchedule] },
  });
  expect(compareDirection(undefined, after).stops.added).toEqual([stop]);
});
