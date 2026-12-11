"""AWS Lambda entry points.

planner (EventBridge Scheduler, daily 04:00 America/Santiago):
    lists routes, records added/removed ones, writes the run record and
    enqueues one message per route in an SQS FIFO queue (single group, so
    messages are processed strictly one batch at a time).

finalizer (Step Functions, after the sweep):
    closes finished runs, applies the quarantine gate (publishes clean
    candidates, holds anomalous ones) and publishes serving/runs.json.
    Reports whether the newest run is done and how many routes were published,
    so the orchestration knows whether to rebuild Silver/Gold.

fetcher (SQS FIFO event source):
    processes each message with `process_route`. Route-level failures are
    recorded and NOT retried (to avoid hammering the API); only unexpected
    errors are reported back so SQS retries them and, eventually, sends them
    to the DLQ. An open circuit writes an abort marker that makes the rest of
    the run's messages a no-op.
"""

from __future__ import annotations

import json
import os
import uuid
from dataclasses import asdict
from datetime import date, datetime
from typing import Any
from zoneinfo import ZoneInfo

from . import bronze
from .gate.gate import mark_built
from .redcl import CircuitOpenError, RedClClient
from .redcl.contracts import validate_route_codes
from .runs import finalize_runs, record_build
from .storage import ObjectStore, S3Store
from .sweep import (
    RUNS_PREFIX,
    SERVICES_PREFIX,
    RouteResult,
    RouteStatus,
    process_route,
    stage_listing,
)

SANTIAGO = ZoneInfo("America/Santiago")
MESSAGE_GROUP = "redcl-sweep"
SQS_BATCH = 10


def santiago_today() -> date:
    return datetime.now(SANTIAGO).date()


def results_prefix(fetched: str, run_id: str) -> str:
    return f"ops/route_results/run_date={fetched}/run_id={run_id}"


def abort_key(fetched: str, run_id: str) -> str:
    return f"{results_prefix(fetched, run_id)}/_ABORTED"


def plan(
    client: RedClClient,
    store: ObjectStore,
    sqs: Any,
    queue_url: str,
    fetched: date,
    limit: int | None = None,
    only: list[str] | None = None,
    trigger: str | None = None,
) -> dict:
    """`limit` caps how many routes are enqueued and `only` restricts them to the
    given codes (manual test runs and targeted reprocessing)."""
    run_id = str(uuid.uuid4())
    day = fetched.isoformat()
    codes = validate_route_codes(client.list_route_codes())

    previous = bronze.read_latest(store, SERVICES_PREFIX)
    added = sorted(set(codes) - set(previous)) if previous is not None else []
    removed = sorted(set(previous) - set(codes)) if previous is not None else []
    listing = stage_listing(store, codes)

    wanted = set(only) if only else None
    selected = [c for c in codes if wanted is None or c in wanted][:limit]
    record = {
        "run_id": run_id,
        "pipeline": "redcl_daily_sweep",
        "status": "enqueued",
        "started_at": datetime.now(SANTIAGO).isoformat(timespec="seconds"),
        "fetched_date": day,
        "routes_listed": len(codes),
        "routes_enqueued": len(selected),
        "routes_added": added,
        "routes_removed": removed,
        "scope": "full" if wanted is None and limit is None else "partial",
        "listing": listing,
        **({"trigger": trigger} if trigger else {}),
    }
    store.put(f"{RUNS_PREFIX}/run_date={day}/{run_id}.json", json.dumps(record).encode())
    for start in range(0, len(selected), SQS_BATCH):
        entries = [
            {
                "Id": str(i),
                "MessageBody": json.dumps({"run_id": run_id, "code": code, "fetched": day}),
                "MessageGroupId": MESSAGE_GROUP,
                "MessageDeduplicationId": f"{run_id}-{i}",
            }
            for i, code in enumerate(selected[start : start + SQS_BATCH], start=start)
        ]
        response = sqs.send_message_batch(QueueUrl=queue_url, Entries=entries)
        if response.get("Failed"):
            raise RuntimeError(f"failed to enqueue: {response['Failed']}")

    return record


def fetch_batch(client: RedClClient, store: ObjectStore, records: list[dict]) -> dict:
    failures = []
    for record in records:
        try:
            message = json.loads(record["body"])
            run_id, code, day = message["run_id"], message["code"], message["fetched"]
            if store.get_metadata(abort_key(day, run_id)) is not None:
                continue
            try:
                result = process_route(client, store, code)
            except CircuitOpenError as error:
                store.put(abort_key(day, run_id), str(error).encode())
                result = RouteResult(code, RouteStatus.FETCH_ERROR, f"aborted: {error}")
            body = json.dumps(asdict(result))
            store.put(f"{results_prefix(day, run_id)}/{code}.json", body.encode())
        except Exception:
            failures.append({"itemIdentifier": record["messageId"]})
    return {"batchItemFailures": failures}


# --- Lambda wiring (module-level clients are reused across warm invocations,
# which also keeps the rate limiter's state between batches). ---

_client = RedClClient()
_store: S3Store | None = None
_sqs: Any = None


def _aws() -> tuple[S3Store, Any]:
    global _store, _sqs
    if _store is None:
        import boto3  # provided by the Lambda runtime

        _store = S3Store(os.environ["DATA_LAKE_BUCKET"], boto3.client("s3"))
        _sqs = boto3.client("sqs")
    return _store, _sqs


def planner_handler(event: dict, context: Any) -> dict:
    store, sqs = _aws()
    event = event if isinstance(event, dict) else {}
    return plan(
        _client,
        store,
        sqs,
        os.environ["QUEUE_URL"],
        santiago_today(),
        limit=event.get("limit"),
        only=event.get("codes"),
        trigger=event.get("trigger"),
    )


def fetcher_handler(event: dict, context: Any) -> dict:
    store, _ = _aws()
    return fetch_batch(_client, store, event.get("Records", []))


def finalizer_handler(event: dict, context: Any) -> dict:
    store, _ = _aws()
    if isinstance(event, dict) and "built" in event:
        mark_built(store, event["built"])
        if event.get("buildId"):  # traceability id; absent in older state machines
            record_build(store, event["buildId"], event.get("buildSource", "sweep"))
        return {}
    topic = os.environ.get("ALERTS_TOPIC_ARN")
    return finalize_runs(store, notify=_notifier(topic) if topic else None)


def _notifier(topic: str) -> Any:
    def notify(titles: list[str]) -> None:
        import boto3  # provided by the Lambda runtime

        lines = "\n".join(f"- {title}" for title in titles[:20])
        boto3.client("sns").publish(
            TopicArn=topic,
            Subject="Red Santiago Data: datos en cuarentena",
            Message=f"Hay {len(titles)} caso(s) por revisar en la sección Revisión:\n{lines}",
        )

    return notify
