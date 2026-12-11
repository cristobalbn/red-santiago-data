import { beforeEach, describe, expect, it, vi } from "vitest";

const send = vi.hoisted(() => vi.fn());

vi.mock("server-only", () => ({}));
vi.mock("@/server/env", () => ({ env: () => ({ AWS_REGION: "us-east-2" }) }));
vi.mock("@aws-sdk/client-cloudwatch", async (importOriginal) => ({
  ...await importOriginal<typeof import("@aws-sdk/client-cloudwatch")>(),
  CloudWatchClient: class { send = send; },
}));

describe("listProjectAlarms", () => {
  beforeEach(() => {
    vi.resetModules();
    send.mockReset();
  });

  it("maps every page to a short redacted reason and the time the state changed", async () => {
    const changedAt = new Date("2026-11-22T07:30:00Z");
    send.mockResolvedValueOnce({
      MetricAlarms: [{
        AlarmName: "rsd-dev-dlq",
        AlarmArn: "arn:aws:cloudwatch:us-east-2:123456789012:alarm:rsd-dev-dlq",
        StateValue: "ALARM",
        StateReason: `  Umbral superado en arn:aws:sqs:us-east-2:123456789012:dlq (123456789012).\n${"Dato ".repeat(50)}`,
        StateTransitionedTimestamp: changedAt,
        StateUpdatedTimestamp: new Date("2026-11-22T07:35:00Z"),
      }, { AlarmName: "rsd-dev-partial", StateValue: "INSUFFICIENT_DATA" }],
      NextToken: "more",
    }).mockResolvedValueOnce({
      CompositeAlarms: [{ AlarmName: "rsd-dev-pipeline", StateValue: "OK" }],
    });

    const { listProjectAlarms } = await import("./cloudwatch");
    const alarms = await listProjectAlarms();
    expect(send.mock.calls.map(([command]) => command.input)).toEqual([
      { AlarmNamePrefix: "rsd-dev-", AlarmTypes: ["MetricAlarm", "CompositeAlarm"], NextToken: undefined },
      { AlarmNamePrefix: "rsd-dev-", AlarmTypes: ["MetricAlarm", "CompositeAlarm"], NextToken: "more" },
    ]);
    expect(alarms).toEqual([
      { name: "rsd-dev-dlq", state: "ALARM", reason: expect.stringMatching(/^Umbral superado en \(recurso AWS\) \(\(cuenta\)\)\..*…$/), changedAt },
      { name: "rsd-dev-partial", state: "INSUFFICIENT_DATA", reason: null, changedAt: null },
      { name: "rsd-dev-pipeline", state: "OK", reason: null, changedAt: null },
    ]);
    expect(alarms[0].reason!.length).toBeLessThanOrEqual(180);
    expect(JSON.stringify(alarms)).not.toMatch(/arn:aws|123456789012/);
  });

  it("shares pending reads, caches successes for a minute and retries failures", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(0);
    try {
      send.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("unavailable")).mockResolvedValueOnce({});
      const { listProjectAlarms } = await import("./cloudwatch");
      await expect(Promise.all([listProjectAlarms(), listProjectAlarms()])).resolves.toEqual([[], []]);

      now.mockReturnValue(59_999);
      await expect(listProjectAlarms()).resolves.toEqual([]);
      expect(send).toHaveBeenCalledTimes(1);

      now.mockReturnValue(60_000);
      await expect(listProjectAlarms()).rejects.toThrow("unavailable");
      await expect(listProjectAlarms()).resolves.toEqual([]);
      expect(send).toHaveBeenCalledTimes(3);
    } finally {
      now.mockRestore();
    }
  });
});
