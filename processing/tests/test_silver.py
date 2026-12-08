import json
from pathlib import Path

import pytest

from rsd_processing.silver import (
    TABLE_DESCRIPTIONS,
    TABLES,
    flatten_route,
    last_of_each_day,
    normalize_day_type,
    parse_version_key,
)

FIXTURE = Path(__file__).parents[2] / "ingestion" / "tests" / "fixtures" / "recorrido_101.json"


@pytest.fixture
def route():
    return json.loads(FIXTURE.read_text(encoding="utf-8"))


@pytest.fixture
def tables(route):
    return flatten_route("101", route)


def test_rows_match_declared_columns(tables):
    for name, rows in tables.items():
        expected = [column for column, _ in TABLES[name]]
        assert rows, name
        assert all(list(row) == expected for row in rows), name


def test_row_counts_follow_payload(route, tables):
    ida, regreso = route["ida"], route["regreso"]
    assert len(tables["routes"]) == 1
    assert len(tables["route_directions"]) == 2
    assert len(tables["route_stops"]) == len(ida["paraderos"]) + len(regreso["paraderos"])
    assert len(tables["route_shapes"]) == len(ida["path"]) + len(regreso["path"])
    assert len(tables["schedules"]) == len(ida["horarios"]) + len(regreso["horarios"])


def test_operator_fields(tables):
    assert tables["routes"][0] | {} == {
        "route_code": "101",
        "operator_id": 4,
        "operator_name": "Express de Santiago Uno S.A.",
        "operator_color": "#F7941D",
        "operator_url": "http://www.transantiago.cl/es/empresas/express.html",
        "has_ida": True,
        "has_regreso": True,
    }


def test_stop_coordinates_are_lat_lon_inside_santiago(tables):
    for stop in tables["route_stops"]:
        assert -34.0 < stop["lat"] < -33.0
        assert -71.2 < stop["lon"] < -70.3
        assert stop["coords_consistent"] is True


def test_stop_sequences_start_at_one_per_direction(tables):
    ida = [s["stop_sequence"] for s in tables["route_stops"] if s["direction"] == "ida"]
    assert ida == list(range(1, len(ida) + 1))


def test_inconsistent_registry_coordinates_are_flagged(route):
    route["ida"]["paraderos"][0]["stop"]["stopCoordenadaX"] = "-70.6"  # swapped
    first = flatten_route("101", route)["route_stops"][0]
    assert first["coords_consistent"] is False


def test_schedules_normalize_day_types(tables):
    assert {s["day_type"] for s in tables["schedules"]} == {
        "weekday",
        "saturday",
        "sunday_holiday",
    }


@pytest.mark.parametrize(
    "raw, expected",
    [("Lunes a Viernes", "weekday"), ("SÁBADO", "saturday"), ("  ", "unknown"), (None, "unknown")],
)
def test_normalize_day_type(raw, expected):
    assert normalize_day_type(raw) == expected


def test_single_direction_route(route):
    route["regreso"] = {}
    tables = flatten_route("101", route)
    assert tables["routes"][0]["has_regreso"] is False
    assert {d["direction"] for d in tables["route_directions"]} == {"ida"}


def test_parse_version_key():
    key = "s3://b/bronze/redcl/recorrido/codsint=B08%2F1/fetched_date=2026-11-22/B08%2F1_abc123.json.gz"
    assert parse_version_key(key) == ("B08/1", "2026-11-22", "abc123")


def test_every_table_has_a_description():
    assert set(TABLE_DESCRIPTIONS) == set(TABLES)


def test_only_the_last_version_of_each_day_is_kept():
    def key(day, digest):
        return f"bronze/redcl/recorrido/codsint=101/fetched_date={day}/101_{digest}.json.gz"

    files = [
        (key("2026-12-07", "a"), 1),
        (key("2026-12-08", "c"), 3),  # written back after "b": the day ends on it
        (key("2026-12-08", "b"), 2),
    ]
    assert last_of_each_day(files) == {key("2026-12-07", "a"), key("2026-12-08", "c")}
