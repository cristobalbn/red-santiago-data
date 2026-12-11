import "server-only";

import { CloudWatchClient, DescribeAlarmsCommand, type MetricAlarm } from "@aws-sdk/client-cloudwatch";

import { env } from "@/server/env";
import { platformResources } from "@/server/platform";

import { redactReason } from "./redact-reason";

const CACHE_TTL_MS = 60_000;
const READ_TIMEOUT_MS = 5_000;
const MAX_REASON_LENGTH = 180;

export type AlarmView = {
  name: string;
  state: NonNullable<MetricAlarm["StateValue"]>;
  reason: string | null;
  changedAt: Date | null;
};

let client: CloudWatchClient | undefined;
let cache: { alarms: AlarmView[]; checkedAt: number } | undefined;
let pending: Promise<AlarmView[]> | undefined;

async function readAlarms(): Promise<AlarmView[]> {
  client ??= new CloudWatchClient({ region: env().AWS_REGION });
  const abortSignal = AbortSignal.timeout(READ_TIMEOUT_MS);
  const alarms: AlarmView[] = [];
  let nextToken: string | undefined;

  do {
    const page = await client.send(new DescribeAlarmsCommand({
      AlarmNamePrefix: platformResources.alarmNamePrefix,
      AlarmTypes: ["MetricAlarm", "CompositeAlarm"],
      NextToken: nextToken,
    }), { abortSignal });
    for (const alarm of [...(page.MetricAlarms ?? []), ...(page.CompositeAlarms ?? [])]) {
      if (!alarm.AlarmName || !alarm.StateValue) continue;

      const reason = redactReason(alarm.StateReason ?? "").replace(/\s+/g, " ").trim();
      alarms.push({
        name: redactReason(alarm.AlarmName),
        state: alarm.StateValue,
        reason: reason.length > MAX_REASON_LENGTH ? `${reason.slice(0, MAX_REASON_LENGTH - 1).trimEnd()}…` : reason || null,
        changedAt: alarm.StateTransitionedTimestamp ?? null,
      });
    }
    nextToken = page.NextToken;
  } while (nextToken);

  return alarms;
}

export async function listProjectAlarms(): Promise<AlarmView[]> {
  if (cache && Date.now() - cache.checkedAt < CACHE_TTL_MS) return cache.alarms;

  pending ??= readAlarms().then((alarms) => {
    cache = { alarms, checkedAt: Date.now() };
    return alarms;
  }).finally(() => {
    pending = undefined;
  });
  return pending;
}
