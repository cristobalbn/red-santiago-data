import copy
import json
from datetime import UTC, date, datetime

import pytest
from test_sweep import FakeClient

from rsd_ingestion import bronze
from rsd_ingestion.gate import board, rules
from rsd_ingestion.gate.gate import (
    SERVICES_PREFIX,
    DecisionError,
    decide,
    mark_built,
    unbuilt_marker,
)
from rsd_ingestion.storage import LocalStore
from rsd_ingestion.sweep import run_sweep

NOW = datetime(2026, 11, 24, 12, 0, tzinfo=UTC)
CODES = [str(100 + n) for n in range(20)]


@pytest.fixture
def store(tmp_path):
    return LocalStore(tmp_path)


@pytest.fixture
def routes(store, route_101):
    """Twenty published routes."""
    routes = {code: copy.deepcopy(route_101) for code in CODES}
    sweep(store, routes, day=1)
    return routes


def sweep(store, routes, day=2, codes=CODES, only=None):
    return run_sweep(FakeClient(list(codes), routes), store, date(2026, 11, 22 + day), only=only)


def published(store, code):
    return bronze.read_latest(store, bronze.route_prefix(code))


def board_document(store):
    return json.loads(store.get(board.SERVING_KEY))


def only_case(store):
    (case,) = board_document(store)["open"]
    return case


def approve(store, case, decision="approve"):
    return decide(store, case["id"], case["revision"], decision, "revisado", "a@b.cl", NOW)


def test_real_payload_matches_the_known_structure(route_101):
    assert rules.structure_tokens(route_101) == set()
    assert rules.value_findings(None, route_101) == []


def test_clean_change_is_published(store, routes):
    routes["101"]["ida"]["destino"] = "Otro destino"
    report = sweep(store, routes)

    assert (report.published, report.held) == (1, 0)
    assert published(store, "101")["ida"]["destino"] == "Otro destino"
    assert board_document(store)["open"] == []


def test_new_field_in_several_routes_is_one_case_and_stays_unpublished(store, routes, route_101):
    for code in ("101", "102"):
        routes[code]["ida"]["tarifa"] = 800
    report = sweep(store, routes)

    assert (report.published, report.held) == (0, 2)
    assert published(store, "101") == route_101
    case = only_case(store)
    assert case["kind"] == "structure"
    assert case["codes"] == ["101", "102"]
    assert case["findings"][0]["detail"] == "Campo nuevo: sentido.tarifa"
    detail = json.loads(store.get(f"serving/quarantine/{case['id']}.json"))
    assert detail["items"][0]["before"]["directions"][0]["stops"]


def test_approving_a_new_field_publishes_it_and_accepts_it_afterwards(store, routes):
    routes["101"]["ida"]["tarifa"] = 800
    sweep(store, routes)
    assert approve(store, only_case(store)) == 1
    assert published(store, "101")["ida"]["tarifa"] == 800

    routes["102"]["ida"]["tarifa"] = 900
    assert sweep(store, routes, day=3).published == 1
    assert board_document(store)["decided"][0]["status"] == "approved"


def test_stop_drop_is_held_and_rejection_is_remembered(store, routes, route_101):
    routes["101"]["ida"]["paraderos"] = routes["101"]["ida"]["paraderos"][:10]
    sweep(store, routes)
    case = only_case(store)
    assert case["id"] == "route-101"
    assert case["findings"][0]["rule"] == "stops_drop"

    assert approve(store, case, "reject") == 0
    report = sweep(store, routes, day=3)
    assert (report.published, report.held) == (0, 1)
    assert board_document(store)["open"] == []
    assert published(store, "101") == route_101


def test_coordinates_outside_santiago_are_held(store, routes):
    routes["101"]["ida"]["paraderos"][0]["pos"] = [40.4, -3.7]
    sweep(store, routes)
    assert only_case(store)["findings"][0]["rule"] == "out_of_area"


def test_source_reverting_closes_the_case(store, routes, route_101):
    routes["101"]["ida"]["tarifa"] = 800
    sweep(store, routes)
    routes["101"] = copy.deepcopy(route_101)
    sweep(store, routes, day=3)
    assert board_document(store)["open"] == []


def test_decision_must_match_what_was_reviewed(store, routes):
    routes["101"]["ida"]["tarifa"] = 800
    sweep(store, routes)
    seen = only_case(store)
    routes["101"]["ida"]["tarifa"] = 900
    sweep(store, routes, day=3)

    with pytest.raises(DecisionError) as error:
        approve(store, seen)
    assert error.value.code == "conflict"


def test_broken_format_cannot_be_approved(store, routes):
    del routes["101"]["negocio"]
    sweep(store, routes)
    case = only_case(store)
    assert (case["kind"], case["approvable"]) == ("contract", False)
    with pytest.raises(DecisionError):
        approve(store, case)
    approve(store, case, "reject")
    assert board_document(store)["open"] == []


def test_mass_change_holds_everything_including_clean_routes(store, routes, route_101):
    for code in CODES[:8]:
        routes[code]["ida"]["destino"] = "Cambio masivo"
    report = sweep(store, routes)

    assert (report.published, report.held) == (0, 8)
    assert all(published(store, code) == route_101 for code in CODES)
    case = only_case(store)
    assert (case["id"], case["itemCount"]) == ("sweep", 8)
    assert case["findings"][0]["rule"] == "mass_change"

    # A targeted reload while it is held must not publish one of its routes.
    assert sweep(store, routes, day=3, only=["100"]).published == 0
    assert published(store, "100") == route_101

    assert approve(store, only_case(store)) == 8
    assert published(store, "100")["ida"]["destino"] == "Cambio masivo"


def test_mass_removal_holds_the_route_list(store, routes):
    sweep(store, routes, codes=CODES[:10])
    assert bronze.read_latest(store, SERVICES_PREFIX) == CODES
    case = only_case(store)
    assert case["findings"][0]["rule"] == "mass_removal"

    approve(store, case)
    assert bronze.read_latest(store, SERVICES_PREFIX) == CODES[:10]


def test_a_held_sweep_never_includes_what_cannot_be_processed(store, routes):
    for code in CODES[:8]:
        routes[code]["ida"]["destino"] = "Cambio masivo"
    del routes["119"]["negocio"]
    sweep(store, routes)
    cases = {case["id"]: case for case in board_document(store)["open"]}
    assert set(cases) == {"sweep", "contract-119"}
    assert "119" not in cases["sweep"]["codes"]


def test_partial_load_does_not_publish_a_held_route_list(store, routes):
    for code in CODES[:8]:
        routes[code]["ida"]["destino"] = "Cambio masivo"
    sweep(store, routes, codes=CODES[:-1])
    sweep(store, routes, day=3, codes=CODES[:-1], only=["100"])
    assert bronze.read_latest(store, SERVICES_PREFIX) == CODES
    assert only_case(store)["itemCount"] == 8


def test_tampered_candidate_is_not_published(store, routes):
    routes["101"]["ida"]["tarifa"] = 800
    sweep(store, routes)
    case = only_case(store)
    digest = board.load_state(store)["cases"][case["id"]]["items"][0]["hash"]
    board.save_candidate(store, "101", digest, {**routes["101"], "extra": 1})
    with pytest.raises(DecisionError):
        approve(store, case)
    assert "extra" not in published(store, "101")


def test_failed_save_can_be_retried(store, routes, monkeypatch):
    routes["101"]["ida"]["tarifa"] = 800
    sweep(store, routes)
    case, put = only_case(store), store.put

    def failing(key, *args):
        if key == board.SERVING_KEY:
            raise OSError("S3 unavailable")
        put(key, *args)

    monkeypatch.setattr(store, "put", failing)
    with pytest.raises(OSError):
        approve(store, case)
    monkeypatch.setattr(store, "put", put)
    assert approve(store, case) == 1


def test_rebuild_stays_pending_until_it_succeeds(store, routes):
    marker = unbuilt_marker(store)
    assert marker
    mark_built(store, "older")
    assert unbuilt_marker(store) == marker
    mark_built(store, marker)
    assert unbuilt_marker(store) == ""
