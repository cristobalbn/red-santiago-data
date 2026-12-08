import json
from datetime import UTC, datetime, timedelta

import pytest

from rsd_ingestion import bronze
from rsd_ingestion.gate.gate import SERVICES_PREFIX
from rsd_ingestion.operator import LOADS_KEY, LOCK_KEY, handle
from rsd_ingestion.storage import LocalStore

NOW = datetime(2026, 11, 24, 12, 0, tzinfo=UTC)


class FakePipeline:
    def __init__(self, busy=False):
        self.is_busy, self.planned, self.rebuilds = busy, [], []

    def busy(self):
        return self.is_busy

    def plan(self, codes):
        self.planned.append(codes)
        return {"run_id": "run-1"}

    def rebuild(self, force):
        self.rebuilds.append(force)


@pytest.fixture
def store(tmp_path):
    store = LocalStore(tmp_path)
    bronze.write_if_changed(store, SERVICES_PREFIX, "servicios", ["101", "102"], NOW.date())
    return store


def load(store, pipeline, now=NOW, **event):
    request = {"action": "load", "reason": "dato reportado", "actor": "a@b.cl", **event}
    return handle(store, pipeline, request, now)


def test_route_reload_plans_only_those_codes_and_records_it(store):
    pipeline = FakePipeline()
    result = load(store, pipeline, type="routes", codes=["101"])

    assert result["ok"] and result["runId"] == "run-1"
    assert (pipeline.planned, pipeline.rebuilds) == ([["101"]], [False])
    assert json.loads(store.get(LOADS_KEY))["loads"][0]["codes"] == ["101"]
    assert store.get(LOCK_KEY) is None


@pytest.mark.parametrize("codes", [[], ["999"], ["../x"], [str(n) for n in range(21)], "101"])
def test_invalid_codes_are_refused(store, codes):
    pipeline = FakePipeline()
    assert load(store, pipeline, type="routes", codes=codes)["code"] == "invalid"
    assert pipeline.planned == []


def test_full_load_has_a_cooldown(store):
    pipeline = FakePipeline()
    assert load(store, pipeline, type="full")["ok"]
    later = load(store, pipeline, now=NOW + timedelta(hours=1), type="full")
    assert later["code"] == "cooldown"
    assert "(hora de Santiago)" in later["message"] and "+00:00" not in later["message"]
    assert load(store, pipeline, now=NOW + timedelta(hours=13), type="full")["ok"]


def test_reprocess_never_asks_the_source(store):
    pipeline = FakePipeline()
    assert load(store, pipeline, type="reprocess")["ok"]
    assert (pipeline.planned, pipeline.rebuilds) == ([], [True])


def test_nothing_changes_while_busy_or_locked(store):
    assert load(store, FakePipeline(busy=True), type="full")["code"] == "busy"
    store.put(LOCK_KEY, NOW.isoformat().encode())
    assert load(store, FakePipeline(), type="full")["code"] == "busy"
    # A lock left behind by a dead request expires.
    assert load(store, FakePipeline(), now=NOW + timedelta(minutes=6), type="full")["ok"]


def test_deciding_an_unknown_case(store):
    request = {
        "action": "decide",
        "caseId": "route-101",
        "revision": "abc",
        "decision": "approve",
        "reason": "revisado",
        "actor": "a@b.cl",
    }
    assert handle(store, FakePipeline(), request, NOW)["code"] == "not_found"


def test_status(store):
    status = handle(store, FakePipeline(), {"action": "status"}, NOW)
    assert status == {"ok": True, "busy": False, "nextFullAt": None}


def test_only_one_request_takes_over_a_stale_lock(store):
    store.put(LOCK_KEY, (NOW - timedelta(hours=1)).isoformat().encode())
    stale = store.get(LOCK_KEY)
    assert load(store, FakePipeline(), type="reprocess")["ok"]
    # A second request that had read the same stale stamp cannot claim it again.
    store.put(LOCK_KEY, stale)
    assert load(store, FakePipeline(), type="reprocess")["code"] == "busy"
