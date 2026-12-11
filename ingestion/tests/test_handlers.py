import json
from datetime import date

import pytest
from test_sweep import FakeClient

from rsd_ingestion.handlers import abort_key, fetch_batch, plan, results_prefix
from rsd_ingestion.redcl import CircuitOpenError
from rsd_ingestion.storage import LocalStore

DAY = date(2026, 11, 22)


class FakeSQS:
    def __init__(self):
        self.batches = []

    def send_message_batch(self, QueueUrl, Entries):
        self.batches.append(Entries)
        return {"Successful": Entries}


@pytest.fixture
def store(tmp_path):
    return LocalStore(tmp_path)


def records_from(sqs):
    return [
        {"messageId": e["MessageDeduplicationId"], "body": e["MessageBody"]}
        for batch in sqs.batches
        for e in batch
    ]


def test_plan_enqueues_one_fifo_message_per_route(store, route_101):
    codes = [str(n) for n in range(23)]
    sqs = FakeSQS()
    record = plan(FakeClient(codes, {}), store, sqs, "q", DAY)

    assert [len(b) for b in sqs.batches] == [10, 10, 3]
    entries = [e for b in sqs.batches for e in b]
    assert {e["MessageGroupId"] for e in entries} == {"redcl-sweep"}
    assert len({e["MessageDeduplicationId"] for e in entries}) == 23
    assert json.loads(entries[0]["MessageBody"]) == {
        "run_id": record["run_id"],
        "code": "0",
        "fetched": "2026-11-22",
    }
    assert record["status"] == "enqueued"


def test_fetch_batch_stores_routes_and_results(store, route_101, tmp_path):
    sqs = FakeSQS()
    client = FakeClient(["101", "102"], {"101": route_101, "102": route_101})
    run = plan(client, store, sqs, "q", DAY)

    assert fetch_batch(client, store, records_from(sqs)) == {"batchItemFailures": []}
    result = tmp_path / results_prefix("2026-11-22", run["run_id"]) / "101.json"
    assert json.loads(result.read_text())["status"] == "new"


def test_open_circuit_writes_abort_marker_and_skips_rest(store, route_101):
    sqs = FakeSQS()
    client = FakeClient(
        ["101", "102", "103"],
        {"103": route_101},
        errors={"101": CircuitOpenError("stop"), "102": CircuitOpenError("stop")},
    )
    run = plan(client, store, sqs, "q", DAY)
    fetch_batch(client, store, records_from(sqs))

    assert store.get_metadata(abort_key("2026-11-22", run["run_id"])) is not None
    assert client.fetched == ["101"]


def test_malformed_message_is_reported_for_retry(store):
    out = fetch_batch(FakeClient([], {}), store, [{"messageId": "m1", "body": "not json"}])
    assert out == {"batchItemFailures": [{"itemIdentifier": "m1"}]}


def test_plan_limit_caps_enqueued_routes(store):
    sqs = FakeSQS()
    record = plan(FakeClient([str(n) for n in range(30)], {}), store, sqs, "q", DAY, limit=3)
    assert sum(len(b) for b in sqs.batches) == 3
    assert record["routes_listed"] == 30
    assert record["routes_enqueued"] == 3


def test_plan_only_enqueues_requested_codes(store):
    sqs = FakeSQS()
    record = plan(FakeClient(["101", "102", "103"], {}), store, sqs, "q", DAY, only=["103", "999"])
    bodies = [json.loads(e["MessageBody"])["code"] for b in sqs.batches for e in b]
    assert bodies == ["103"]
    assert record["routes_enqueued"] == 1


def test_run_is_recorded_even_if_enqueueing_fails(tmp_path):
    class BrokenQueue:
        def send_message_batch(self, **_):
            raise OSError("SQS unavailable")

    class Client:
        def list_route_codes(self):
            return ["101"]

    store = LocalStore(tmp_path)
    with pytest.raises(OSError):
        plan(Client(), store, BrokenQueue(), "queue", date(2026, 11, 22))
    assert store.list("ops/pipeline_runs/")


def test_finalizer_records_the_build_id_and_tolerates_events_without_it(store, monkeypatch):
    import rsd_ingestion.handlers as handlers

    monkeypatch.setattr(handlers, "_aws", lambda: (store, None))
    handlers.finalizer_handler({"built": ""}, None)  # older state machine: no buildId
    assert store.get("serving/runs.json") is None

    handlers.finalizer_handler({"built": "", "buildId": "run-1", "buildSource": "sweep"}, None)
    assert json.loads(store.get("serving/runs.json"))["lastBuild"]["id"] == "run-1"
