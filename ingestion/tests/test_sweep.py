import copy
import gzip
import json
from datetime import date

import pytest

from rsd_ingestion import bronze
from rsd_ingestion.redcl import CircuitOpenError, RedClError
from rsd_ingestion.storage import LocalStore
from rsd_ingestion.sweep import RouteStatus, run_sweep

DAY1, DAY2 = date(2026, 11, 22), date(2026, 11, 23)


class FakeClient:
    """In-memory stand-in for RedClClient."""

    def __init__(self, codes, routes, errors=None):
        self.codes, self.routes, self.errors = codes, routes, errors or {}
        self.fetched: list[str] = []

    def list_route_codes(self):
        return list(self.codes)

    def get_route(self, code):
        self.fetched.append(code)
        if code in self.errors:
            raise self.errors[code]
        return copy.deepcopy(self.routes[code])


@pytest.fixture
def store(tmp_path):
    return LocalStore(tmp_path)


def statuses(report):
    return {r.code: r.status for r in report.results}


def test_first_sweep_stores_every_route_as_new(store, route_101):
    client = FakeClient(["101", "102"], {"101": route_101, "102": route_101})
    report = run_sweep(client, store, DAY1)

    assert report.status == "succeeded"
    assert statuses(report) == {"101": RouteStatus.NEW, "102": RouteStatus.NEW}
    latest = store.get(f"{bronze.route_prefix('101')}/latest.json.gz")
    assert json.loads(gzip.decompress(latest)) == route_101


def test_second_sweep_only_writes_changed_routes(store, route_101, tmp_path):
    routes = {"101": route_101, "102": copy.deepcopy(route_101)}
    run_sweep(FakeClient(["101", "102"], routes), store, DAY1)

    routes["102"]["ida"]["destino"] = "Nuevo destino"
    report = run_sweep(FakeClient(["101", "102"], routes), store, DAY2)

    assert statuses(report) == {"101": RouteStatus.UNCHANGED, "102": RouteStatus.CHANGED}
    day2 = list(tmp_path.glob("bronze/redcl/recorrido/*/fetched_date=2026-11-23/*.json.gz"))
    assert [p.parent.parent.name for p in day2] == ["codsint=102"]


def test_detects_added_and_removed_routes(store, route_101):
    routes = {"101": route_101, "102": route_101, "103": route_101}
    run_sweep(FakeClient(["101", "102"], routes), store, DAY1)
    report = run_sweep(FakeClient(["101", "103"], routes), store, DAY2)

    assert report.routes_added == ["103"]
    assert report.routes_removed == ["102"]


def test_contract_violation_is_quarantined_not_stored(store, route_101, tmp_path):
    broken = copy.deepcopy(route_101)
    del broken["negocio"]
    report = run_sweep(FakeClient(["101"], {"101": broken}), store, DAY1)

    assert statuses(report) == {"101": RouteStatus.CONTRACT_ERROR}
    assert store.get(f"{bronze.route_prefix('101')}/latest.json.gz") is None
    assert list(tmp_path.glob("ops/quarantine/candidates/101/*.json.gz"))
    assert report.held == 1


def test_empty_payload_is_no_data_not_an_error(store, tmp_path):
    report = run_sweep(FakeClient(["F25"], {"F25": {}}), store, DAY1)
    assert statuses(report) == {"F25": RouteStatus.NO_DATA}
    assert not list(tmp_path.glob("ops/quarantine/candidates/F25/*"))


def test_fetch_error_skips_route_and_continues(store, route_101):
    client = FakeClient(["101", "102"], {"102": route_101}, errors={"101": RedClError("HTTP 500")})
    report = run_sweep(client, store, DAY1)

    assert report.status == "succeeded"
    assert statuses(report) == {"101": RouteStatus.FETCH_ERROR, "102": RouteStatus.NEW}


def test_open_circuit_aborts_sweep(store, route_101):
    client = FakeClient(
        ["101", "102", "103"],
        {"101": route_101, "103": route_101},
        errors={"102": CircuitOpenError("stop")},
    )
    report = run_sweep(client, store, DAY1)

    assert report.status == "aborted"
    assert client.fetched == ["101", "102"]


def test_run_record_is_always_written(store, tmp_path, route_101):
    report = run_sweep(FakeClient(["101"], {"101": route_101}), store, DAY1)

    record = tmp_path / f"ops/pipeline_runs/run_date=2026-11-22/{report.run_id}.json"
    data = json.loads(record.read_text(encoding="utf-8"))
    assert data["status"] == "succeeded"
    assert data["counts"]["new"] == 1


def test_only_and_limit_restrict_fetched_routes(store, route_101):
    routes = dict.fromkeys(["101", "102", "103"], route_101)
    client = FakeClient(["101", "102", "103"], routes)
    run_sweep(client, store, DAY1, only=["103", "101"], limit=1)

    assert client.fetched == ["101"]


def test_local_store_rejects_path_traversal(store):
    with pytest.raises(ValueError):
        store.put("../outside.txt", b"x")
