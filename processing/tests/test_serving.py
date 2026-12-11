from rsd_processing.jobs.publish_serving import parse_athena_csv
from rsd_processing.serving import (
    build,
    format_comuna,
    normalize_color,
    parse_path,
    path_length_m,
    queries,
    simplify,
)


def test_helpers():
    assert format_comuna("PEDRO AGUIRRE CERDA") == "Pedro Aguirre Cerda"
    assert format_comuna("SAN JOSÉ DE MAIPO") == "San José de Maipo"
    assert format_comuna("  ") is None
    assert normalize_color("#00A77F") == "#00a77f"
    assert normalize_color("verde") is None
    assert parse_path("-70.6 -33.4;bad;-70.5 -33.5") == [[-70.6, -33.4], [-70.5, -33.5]]
    # One degree of latitude is ~111.2 km.
    assert abs(path_length_m([[-70, -33], [-70, -34]]) - 111_195) < 50


def test_simplify_drops_collinear_points_and_keeps_ends():
    line = [[0, 0], [0.0001, 0], [0.0002, 0], [0.01, 0], [0.01, 0.01]]
    assert simplify(line) == [[0, 0], [0.01, 0], [0.01, 0.01]]
    assert simplify([[0, 0], [1, 1]]) == [[0, 0], [1, 1]]


def test_queries_use_given_databases():
    sql = queries("s_db", "g_db")
    assert set(sql) == {
        "routes",
        "directions",
        "shapes",
        "route_stops",
        "stops",
        "schedules",
        "changes",
    }
    assert "g_db.dim_route" in sql["routes"]
    assert "s_db.route_stops" in sql["route_stops"]


def test_parse_athena_csv_turns_empty_into_none():
    rows = parse_athena_csv('"a","b"\n"1",""\n"x,y","2"\n')
    assert rows == [{"a": "1", "b": None}, {"a": "x,y", "b": "2"}]


def row(**values):
    return {k: (None if v is None else str(v)) for k, v in values.items()}


def sample():
    return {
        "routes": [
            row(
                route_code="101",
                content_hash="h",
                operator_id=1,
                operator_name="Op",
                operator_color="#FF0000",
                has_ida="true",
                has_regreso="true",
                stop_count=3,
                valid_from="2026-11-21",
                first_seen="2026-11-21",
                version_count=1,
            ),
        ],
        "directions": [
            row(
                route_code="101",
                direction="ida",
                destination="Centro",
                is_itinerary="false",
                stop_count=2,
            ),
            row(
                route_code="101",
                direction="regreso",
                destination="Barrio",
                is_itinerary="false",
                stop_count=1,
            ),
            row(
                route_code="999",
                direction="ida",
                destination="Ghost",
                is_itinerary="false",
                stop_count=0,
            ),
        ],
        "shapes": [row(route_code="101", direction="ida", path="-70 -33;-70 -33.01")],
        "route_stops": [
            row(
                route_code="101",
                direction="ida",
                stop_sequence=2,
                stop_code="PA2",
                stop_name="B",
                comuna="SANTIAGO",
                street_axis="X",
                lat=-33.01,
                lon=-70,
            ),
            row(
                route_code="101",
                direction="ida",
                stop_sequence=1,
                stop_code="PA1",
                stop_name="A",
                comuna="SANTIAGO",
                street_axis="X",
                lat=-33,
                lon=-70,
            ),
            row(
                route_code="101",
                direction="ida",
                stop_sequence=1,
                stop_code="DUP",
                stop_name="dup",
                comuna="X",
                street_axis="X",
                lat=0,
                lon=0,
            ),
        ],
        "stops": [
            row(
                stop_code="PA1", stop_name="A", comuna="SANTIAGO", street_axis="X", lat=-33, lon=-70
            ),
            row(
                stop_code="PA2", stop_name="B", comuna="ÑUÑOA", street_axis="X", lat=-33.01, lon=-70
            ),
            row(
                stop_code="BAD",
                stop_name="no coords",
                comuna="X",
                street_axis="X",
                lat=None,
                lon=None,
            ),
        ],
        "schedules": [
            row(
                route_code="101",
                direction="ida",
                day_type="weekday",
                day_type_raw="Lunes a Viernes",
                start_time="05:30",
                end_time="23:00",
            ),
        ],
        "changes": [
            row(
                route_code="101",
                content_hash="h",
                change_date="2026-11-21",
                change_type="new",
                operator_changed="false",
                stops_changed="false",
                shape_changed="false",
                schedule_changed="false",
            ),
        ],
    }


def test_build_assembles_documents():
    docs = build(sample(), "2026-11-22T08:00:00+00:00")
    routes = docs["serving/network/routes.json"]["routes"]
    assert [r["code"] for r in routes] == ["101"]
    assert routes[0]["color"] == "#ff0000"
    assert routes[0]["comunas"] == ["Santiago"]
    assert routes[0]["meters"] > 1000  # 0.01 degree of latitude ~ 1.1 km

    detail = docs["serving/network/route/101.json"]
    ida = detail["directions"][0]
    assert ida["direction"] == "ida"
    assert [s["code"] for s in ida["stops"]] == ["PA1", "PA2"]  # ordered, duplicate dropped
    assert detail["schedules"][0]["start"] == "05:30"
    assert detail["changes"][0]["type"] == "new"

    stops = docs["serving/network/stops.json"]["stops"]
    assert [s["code"] for s in stops] == ["PA1", "PA2"]  # stop without coordinates dropped
    assert stops[1]["comuna"] == "Ñuñoa"
    assert stops[0]["routes"] == ["101"]

    meta = docs["serving/network/meta.json"]
    assert meta["routes"] == 1 and meta["stops"] == 2
    assert meta["retired"] == []
    assert routes[0]["listed"] is True
    assert docs["serving/network/lines.json"]["lines"][0]["code"] == "101"


def test_routes_missing_from_the_listing_are_retired():
    docs = build(sample(), "2026-11-22T08:00:00+00:00", listed={"999"})
    assert docs["serving/network/routes.json"]["routes"][0]["listed"] is False
    assert docs["serving/network/meta.json"]["retired"] == ["101"]


def test_meta_carries_built_from_run_only_when_given():
    with_id = build(sample(), "2026-11-22T08:00:00+00:00", built_from_run="run-1")
    assert with_id["serving/network/meta.json"]["builtFromRun"] == "run-1"
    without = build(sample(), "2026-11-22T08:00:00+00:00")  # an old build, or nothing rebuilt
    assert "builtFromRun" not in without["serving/network/meta.json"]
