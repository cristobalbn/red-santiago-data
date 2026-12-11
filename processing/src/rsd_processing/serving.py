"""Serving layer: the current bus network as JSON files the web reads directly.

Runs at the end of the orchestration, after Gold is built. It queries the
current version of every route in Silver/Gold through Athena and writes:

    serving/network/meta.json             build time and counts
    serving/network/routes.json           one entry per route (list pages)
    serving/network/stops.json            every stop with the routes that serve it
    serving/network/schedules.json        service windows of every direction
    serving/network/route/<code>.json     shape, ordered stops and schedules
    serving/network/changes.json          gold.fct_network_changes

The web keeps only transactional data in PostgreSQL; analytical data comes from
these files, so it never needs a manual sync (decision 017).
"""

from __future__ import annotations

import math
import re
from collections import defaultdict
from collections.abc import Callable, Iterable
from typing import Any

Row = dict[str, Any]  # values are str or None (Athena CSV)
PREFIX = "serving/network"

EARTH_RADIUS_M = 6_371_008.8
LOWERCASE_WORDS = {"de", "del", "y"}


def current(gold: str) -> str:
    return (
        "with cur as (select route_code, content_hash, valid_from "
        f"from {gold}.dim_route where is_current)"
    )


def queries(silver: str, gold: str) -> dict[str, str]:
    """SQL built here only (no user input). Silver holds every version, so rows are
    joined to the current version of each route."""
    cur = current(gold)

    def joined(table: str, alias: str = "s") -> str:
        return (
            f"{silver}.{table} {alias} join cur c "
            f"on c.route_code = {alias}.route_code and c.content_hash = {alias}.content_hash "
            f"and c.valid_from = {alias}.fetched_date"
        )

    return {
        "routes": f"""
            with v as (select route_code, count(*) as version_count, min(valid_from) as first_seen
                       from {gold}.dim_route group by route_code)
            select r.route_code, r.content_hash, r.operator_id, r.operator_name, r.operator_color,
                   r.has_ida, r.has_regreso, r.stop_count,
                   cast(r.valid_from as varchar) as valid_from,
                   cast(v.first_seen as varchar) as first_seen, v.version_count
            from {gold}.dim_route r join v on v.route_code = r.route_code
            where r.is_current""",
        "directions": f"""{cur}
            select s.route_code, s.direction, s.destination, s.is_itinerary, s.stop_count
            from {joined("route_directions")}""",
        "shapes": f"""{cur}
            select s.route_code, s.direction,
                   array_join(array_agg(format('%.5f %.5f', s.lon, s.lat)
                                        order by s.point_sequence), ';') as path
            from {joined("route_shapes")}
            where s.lat is not null and s.lon is not null
            group by s.route_code, s.direction""",
        "route_stops": f"""{cur}
            select s.route_code, s.direction, s.stop_sequence, s.stop_code, s.stop_name, s.comuna,
                   s.street_axis, s.lat, s.lon
            from {joined("route_stops")}""",
        "stops": f"""select stop_code, stop_name, comuna, street_axis, lat, lon
            from {gold}.dim_stop where is_current""",
        "schedules": f"""{cur}
            select s.route_code, s.direction, s.day_type, s.day_type_raw, s.start_time, s.end_time
            from {joined("schedules")}""",
        "changes": f"""select route_code, content_hash, cast(change_date as varchar) as change_date,
                   change_type, operator_changed, stops_changed, shape_changed, schedule_changed
            from {gold}.fct_network_changes""",
    }


# ------------------------------------------------------------------ pure helpers


def to_int(value: str | None) -> int | None:
    return None if value in (None, "") else int(float(value))


def to_float(value: str | None) -> float | None:
    return None if value in (None, "") else float(value)


def to_bool(value: str | None) -> bool:
    return value == "true"


def format_comuna(value: str | None) -> str | None:
    """'PEDRO AGUIRRE CERDA' -> 'Pedro Aguirre Cerda'; connectors stay lowercase."""
    text = (value or "").strip()
    if not text:
        return None
    words = text.lower().split()
    return " ".join(
        w if i > 0 and w in LOWERCASE_WORDS else w[:1].upper() + w[1:] for i, w in enumerate(words)
    )


def normalize_color(value: str | None) -> str | None:
    """'#00A77F' or '00a77f' -> '#00a77f'; anything else -> None."""
    hex_value = (value or "").strip().lstrip("#").lower()
    return f"#{hex_value}" if re.fullmatch(r"[0-9a-f]{6}", hex_value) else None


def parse_path(text: str | None) -> list[list[float]]:
    """'lon lat;lon lat' -> [[lon, lat], ...], dropping broken points."""
    points = []
    for pair in (text or "").split(";"):
        parts = pair.strip().split(" ")
        if len(parts) != 2:
            continue
        try:
            lon, lat = float(parts[0]), float(parts[1])
        except ValueError:
            continue
        if math.isfinite(lon) and math.isfinite(lat):
            points.append([lon, lat])
    return points


def haversine_m(a: list[float], b: list[float]) -> float:
    lon1, lat1, lon2, lat2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = (
        math.sin((lat2 - lat1) / 2) ** 2
        + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    )
    return 2 * EARTH_RADIUS_M * math.asin(min(1.0, math.sqrt(h)))


def path_length_m(path: list[list[float]]) -> int:
    return round(sum(haversine_m(path[i - 1], path[i]) for i in range(1, len(path))))


def simplify(path: list[list[float]], tolerance: float = 0.0002) -> list[list[float]]:
    """Douglas-Peucker in degrees (~20 m at Santiago's latitude). Keeps both ends."""
    if len(path) < 3:
        return path

    def distance(p: list[float], a: list[float], b: list[float]) -> float:
        dx, dy = b[0] - a[0], b[1] - a[1]
        if dx == dy == 0:
            return math.hypot(p[0] - a[0], p[1] - a[1])
        t = max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)))
        return math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy))

    keep = [False] * len(path)
    keep[0] = keep[-1] = True
    stack = [(0, len(path) - 1)]
    while stack:
        start, end = stack.pop()
        best, index = 0.0, -1
        for i in range(start + 1, end):
            d = distance(path[i], path[start], path[end])
            if d > best:
                best, index = d, i
        if best > tolerance:
            keep[index] = True
            stack += [(start, index), (index, end)]
    return [p for p, kept in zip(path, keep, strict=True) if kept]


def unique_by(rows: Iterable[Row], key: Callable[[Row], str]) -> list[Row]:
    """First row per key (Silver could hold a reprocessed duplicate)."""
    seen: dict[str, Row] = {}
    for row in rows:
        seen.setdefault(key(row), row)
    return list(seen.values())


def route_sort_key(code: str) -> tuple[int, str]:
    return (len(code), code)


# ------------------------------------------------------------------ assembly


def build(
    data: dict[str, list[Row]],
    built_at: str,
    listed: set[str] | None = None,
    built_from_run: str | None = None,
) -> dict[str, Any]:
    """Turn the query results into the serving documents (path -> JSON value).

    `listed` is the latest red.cl route listing: a current route missing from it
    was retired (red.cl stopped publishing it) and is flagged `listed: false`.
    `built_from_run` (optional) is the id that triggered the rebuild; it goes to meta.json.
    """
    routes = [
        r for r in unique_by(data["routes"], lambda r: r["route_code"] or "") if r["route_code"]
    ]
    known = {r["route_code"] for r in routes}
    shapes = {f"{s['route_code']}|{s['direction']}": parse_path(s["path"]) for s in data["shapes"]}

    directions: dict[str, list[dict]] = defaultdict(list)
    for d in unique_by(data["directions"], lambda d: f"{d['route_code']}|{d['direction']}"):
        if d["route_code"] not in known or not d["direction"]:
            continue
        path = shapes.get(f"{d['route_code']}|{d['direction']}", [])
        directions[d["route_code"]].append(
            {
                "direction": d["direction"],
                "destination": d["destination"],
                "isItinerary": to_bool(d["is_itinerary"]),
                "stopCount": to_int(d["stop_count"]) or 0,
                "meters": path_length_m(path),
                "path": path,
            }
        )
    for items in directions.values():
        items.sort(key=lambda d: d["direction"])

    route_stops: dict[str, dict[str, list[dict]]] = defaultdict(lambda: defaultdict(list))
    serving_routes: dict[str, set[str]] = defaultdict(set)
    route_comunas: dict[str, set[str]] = defaultdict(set)
    rows = unique_by(
        data["route_stops"], lambda s: f"{s['route_code']}|{s['direction']}|{s['stop_sequence']}"
    )
    for s in rows:
        code = s["route_code"]
        if code not in known or not s["direction"] or s["stop_sequence"] is None:
            continue
        comuna = format_comuna(s["comuna"])
        route_stops[code][s["direction"]].append(
            {
                "sequence": to_int(s["stop_sequence"]),
                "code": s["stop_code"],
                "name": s["stop_name"],
                "comuna": comuna,
                "axis": s["street_axis"],
                "lon": to_float(s["lon"]),
                "lat": to_float(s["lat"]),
            }
        )
        if s["stop_code"]:
            serving_routes[s["stop_code"]].add(code)
        if comuna:
            route_comunas[code].add(comuna)

    schedules: dict[str, list[dict]] = defaultdict(list)
    for s in data["schedules"]:
        if s["route_code"] in known and s["direction"] and s["day_type"]:
            schedules[s["route_code"]].append(
                {
                    "direction": s["direction"],
                    "dayType": s["day_type"],
                    "dayTypeRaw": s["day_type_raw"],
                    "start": s["start_time"],
                    "end": s["end_time"],
                }
            )

    changes: dict[str, list[dict]] = defaultdict(list)
    for c in unique_by(data["changes"], lambda c: f"{c['route_code']}|{c['change_date']}"):
        if c["route_code"] and c["change_date"]:
            changes[c["route_code"]].append(
                {
                    "date": c["change_date"],
                    "type": c["change_type"] or "changed",
                    "stops": to_bool(c["stops_changed"]),
                    "shape": to_bool(c["shape_changed"]),
                    "schedule": to_bool(c["schedule_changed"]),
                    "operator": to_bool(c["operator_changed"]),
                }
            )
    for items in changes.values():
        items.sort(key=lambda c: c["date"], reverse=True)

    stops = sorted(
        (
            {
                "code": s["stop_code"],
                "name": s["stop_name"],
                "comuna": format_comuna(s["comuna"]),
                "axis": s["street_axis"],
                "lon": round(float(s["lon"]), 6),
                "lat": round(float(s["lat"]), 6),
                "routes": sorted(
                    serving_routes.get(s["stop_code"] or "", set()), key=route_sort_key
                ),
            }
            for s in unique_by(data["stops"], lambda s: s["stop_code"] or "")
            if s["stop_code"] and to_float(s["lat"]) is not None and to_float(s["lon"]) is not None
        ),
        key=lambda s: s["code"],
    )

    documents: dict[str, Any] = {}
    summaries = []
    for r in sorted(routes, key=lambda r: route_sort_key(r["route_code"] or "")):
        code = r["route_code"] or ""
        dirs = directions.get(code, [])
        summary = {
            "code": code,
            "operator": r["operator_name"],
            "color": normalize_color(r["operator_color"]),
            "stops": to_int(r["stop_count"]) or 0,
            "meters": max((d["meters"] for d in dirs), default=0),
            "destinations": [
                {
                    "direction": d["direction"],
                    "destination": d["destination"],
                    "meters": d["meters"],
                }
                for d in dirs
            ],
            "comunas": sorted(route_comunas.get(code, set())),
            "validFrom": r["valid_from"],
            "firstSeen": r["first_seen"],
            "versionCount": to_int(r["version_count"]) or 1,
            "listed": listed is None or code in listed,
        }
        summaries.append(summary)
        documents[f"{PREFIX}/route/{code}.json"] = {
            **summary,
            "directions": [
                {
                    **d,
                    "stops": sorted(route_stops[code][d["direction"]], key=lambda s: s["sequence"]),
                }
                for d in dirs
            ],
            "schedules": schedules.get(code, []),
            "changes": changes.get(code, []),
        }

    documents[f"{PREFIX}/routes.json"] = {"builtAt": built_at, "routes": summaries}
    # Every shape, simplified, for the network map's "Trazados" view.
    color_of = {s["code"]: s["color"] for s in summaries}
    documents[f"{PREFIX}/lines.json"] = {
        "builtAt": built_at,
        "lines": [
            {
                "code": code,
                "direction": d["direction"],
                "color": color_of.get(code),
                "path": [[round(lon, 5), round(lat, 5)] for lon, lat in simplify(d["path"])],
            }
            for code, items in directions.items()
            for d in items
            if len(d["path"]) > 1
        ],
    }
    documents[f"{PREFIX}/stops.json"] = {"builtAt": built_at, "stops": stops}
    documents[f"{PREFIX}/schedules.json"] = {
        "builtAt": built_at,
        "schedules": [{"routeCode": code, **s} for code, items in schedules.items() for s in items],
    }
    documents[f"{PREFIX}/changes.json"] = {
        "builtAt": built_at,
        "changes": [{"routeCode": code, **c} for code, items in changes.items() for c in items],
    }
    documents[f"{PREFIX}/meta.json"] = {
        "builtAt": built_at,
        "routes": len(summaries),
        "stops": len(stops),
        "meters": sum(d["meters"] for items in directions.values() for d in items),
        "retired": [s["code"] for s in summaries if not s["listed"]],
        **({"builtFromRun": built_from_run} if built_from_run else {}),
    }
    return documents
