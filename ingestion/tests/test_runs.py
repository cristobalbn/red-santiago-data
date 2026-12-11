import json
from datetime import UTC, datetime, timedelta

import pytest

from rsd_ingestion.runs import SERVING_RUNS_KEY, derive_run, finalize_runs, record_build
from rsd_ingestion.storage import LocalStore

STARTED = "2026-11-22T04:00:00-03:00"
NOW = datetime(2026, 11, 22, 7, 30, tzinfo=UTC)  # 04:30 in Santiago


def record(enqueued=3, listed=3, run_id="11111111-1111-1111-1111-111111111111", status="enqueued"):
    return {
        "run_id": run_id,
        "pipeline": "redcl_daily_sweep",
        "status": status,
        "started_at": STARTED,
        "fetched_date": "2026-11-22",
        "routes_listed": listed,
        "routes_enqueued": enqueued,
        "routes_added": [],
        "routes_removed": [],
    }


def put(store, key, value):
    store.put(key, json.dumps(value).encode())


def results_key(run_id, code):
    return f"ops/route_results/run_date=2026-11-22/run_id={run_id}/{code}.json"


@pytest.fixture
def store(tmp_path):
    return LocalStore(tmp_path)


def test_complete_run_succeeds_and_counts_changes():
    results = [
        {"code": "101", "status": "changed"},
        {"code": "102", "status": "unchanged"},
        {"code": "F25", "status": "contract_error", "detail": "empty"},
    ]
    derived = derive_run(record(), results, aborted=False, now=NOW)
    assert derived.status == "succeeded"
    assert derived.stats["changed"] == 1
    assert derived.stats["failedRoutes"] == [
        {"code": "F25", "status": "contract_error", "detail": "empty"}
    ]
    assert derived.error == "1 recorrido(s) con error"


def test_no_data_is_reported_but_not_an_error():
    results = [
        {"code": "F25", "status": "no_data", "detail": "vacío"},
        {"code": "1", "status": "unchanged"},
    ]
    derived = derive_run(record(enqueued=2, listed=2), results, aborted=False, now=NOW)
    assert derived.status == "succeeded"
    assert derived.error is None
    assert derived.stats["noData"] == 1
    assert derived.stats["failedRoutes"][0]["status"] == "no_data"


def test_incomplete_run_is_running_until_stale():
    results = [{"code": "101", "status": "new"}]
    assert derive_run(record(), results, False, NOW).status == "running"
    late = NOW + timedelta(hours=3)
    assert derive_run(record(), results, False, late).status == "failed"


def test_all_errors_fail_and_abort_wins():
    errors = [{"code": c, "status": "fetch_error"} for c in ("1", "2", "3")]
    assert derive_run(record(), errors, False, NOW).status == "failed"
    assert derive_run(record(), [], True, NOW).status == "aborted"


def test_finalize_closes_runs_and_publishes_serving(store):
    rid = "11111111-1111-1111-1111-111111111111"
    put(store, f"ops/pipeline_runs/run_date=2026-11-22/{rid}.json", record(run_id=rid))
    for code, status in (("101", "new"), ("102", "unchanged"), ("103", "changed")):
        put(store, results_key(rid, code), {"code": code, "status": status})

    report = finalize_runs(store, now=NOW)
    assert report == {
        "runId": rid,
        "status": "succeeded",
        "done": True,
        "changed": 0,
        "marker": "",
        "runs": 1,
    }

    saved = json.loads(store.get(f"ops/pipeline_runs/run_date=2026-11-22/{rid}.json"))
    assert saved["status"] == "succeeded"
    assert saved["finished_at"]
    serving = json.loads(store.get(SERVING_RUNS_KEY))
    assert serving["runs"][0]["stats"]["new"] == 1
    assert serving["runs"][0]["trigger"] == "schedule"

    # Idempotent: a second call leaves the closed run as it was.
    assert finalize_runs(store, now=NOW + timedelta(days=1))["status"] == "succeeded"


def test_running_run_is_reported_not_done(store):
    rid = "22222222-2222-2222-2222-222222222222"
    put(
        store,
        f"ops/pipeline_runs/run_date=2026-11-22/{rid}.json",
        record(run_id=rid, enqueued=418, listed=418),
    )
    put(store, results_key(rid, "101"), {"code": "101", "status": "unchanged"})
    report = finalize_runs(store, now=NOW)
    assert report["done"] is False
    assert report["status"] == "running"
    saved = json.loads(store.get(f"ops/pipeline_runs/run_date=2026-11-22/{rid}.json"))
    assert saved["status"] == "enqueued"  # not rewritten until it ends


def test_empty_lake_is_done(store):
    assert finalize_runs(store, now=NOW)["done"] is True


def test_record_build_is_kept_when_runs_are_republished(store):
    rid = "11111111-1111-1111-1111-111111111111"
    put(store, f"ops/pipeline_runs/run_date=2026-11-22/{rid}.json", record(run_id=rid))
    finalize_runs(store, now=NOW)
    assert "lastBuild" not in json.loads(store.get(SERVING_RUNS_KEY))  # old file: no field

    build = record_build(store, rid, "sweep", now=NOW)
    assert build == {"id": rid, "source": "sweep", "builtAt": NOW.isoformat(timespec="seconds")}
    assert json.loads(store.get(SERVING_RUNS_KEY))["lastBuild"]["id"] == rid

    finalize_runs(store, now=NOW + timedelta(days=1))
    published = json.loads(store.get(SERVING_RUNS_KEY))
    assert published["lastBuild"]["id"] == rid
    assert published["runs"][0]["id"] == rid  # existing fields untouched


def test_record_build_without_a_published_file_creates_it(store):
    record_build(store, "exec-1", "execution", now=NOW)
    document = json.loads(store.get(SERVING_RUNS_KEY))
    assert document["lastBuild"]["source"] == "execution"
