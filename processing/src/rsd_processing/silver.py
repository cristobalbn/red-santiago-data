"""Flatten one bronze route version into Silver rows.

Pure Python (no Spark) so the logic is unit-tested in isolation; the Glue job
only maps these functions over the bronze files.

Every row carries the version key (route_code, content_hash, fetched_date):
Silver keeps every version stored in Bronze, and Gold derives history (SCD2)
from it.

Normalizations applied here:
- coordinates come from `pos` ([lat, lon]); red.cl's `stopCoordenadaX` holds
  the LATITUDE (names are swapped at the source), so it is only used to flag
  inconsistencies, never as longitude;
- day types are mapped to stable codes (weekday / saturday / sunday_holiday);
- times are kept as "HH:MM" strings and validated in data-quality tests.
"""

from __future__ import annotations

from collections.abc import Iterable
from typing import Any

DIRECTIONS = ("ida", "regreso")
DAY_TYPES = {
    "lunes a viernes": "weekday",
    "sábado": "saturday",
    "sabado": "saturday",
    "domingo y festivos": "sunday_holiday",
}

# Column order of each Silver table (also used to build Spark schemas).
TABLES: dict[str, list[tuple[str, str]]] = {
    "routes": [
        ("route_code", "string"),
        ("operator_id", "int"),
        ("operator_name", "string"),
        ("operator_color", "string"),
        ("operator_url", "string"),
        ("has_ida", "boolean"),
        ("has_regreso", "boolean"),
    ],
    "route_directions": [
        ("route_code", "string"),
        ("direction", "string"),
        ("direction_id", "int"),
        ("destination", "string"),
        ("is_itinerary", "boolean"),
        ("stop_count", "int"),
        ("shape_point_count", "int"),
    ],
    "route_stops": [
        ("route_code", "string"),
        ("direction", "string"),
        ("stop_sequence", "int"),
        ("stop_internal_id", "int"),
        ("stop_code", "string"),
        ("stop_simt_code", "string"),
        ("stop_name", "string"),
        ("comuna", "string"),
        ("street_axis", "string"),
        ("stop_type", "int"),
        ("lat", "double"),
        ("lon", "double"),
        ("coords_consistent", "boolean"),
        ("stop_registry_id", "bigint"),
        ("distance", "double"),
    ],
    "route_shapes": [
        ("route_code", "string"),
        ("direction", "string"),
        ("point_sequence", "int"),
        ("lat", "double"),
        ("lon", "double"),
    ],
    "schedules": [
        ("route_code", "string"),
        ("direction", "string"),
        ("day_type", "string"),
        ("day_type_raw", "string"),
        ("start_time", "string"),
        ("end_time", "string"),
    ],
}
VERSION_COLUMNS = [("content_hash", "string"), ("fetched_date", "date")]

TABLE_DESCRIPTIONS: dict[str, str] = {
    "routes": "Recorridos y su empresa operadora, una fila por versión almacenada en Bronze.",
    "route_directions": "Sentidos (ida/regreso) de cada recorrido, destino y tamaño del trazado.",
    "route_stops": "Paraderos de cada sentido en orden, con comuna, eje y coordenadas.",
    "route_shapes": "Puntos del trazado de cada sentido, en orden.",
    "schedules": "Horarios de inicio y fin por sentido y tipo de día normalizado.",
}

Row = dict[str, Any]


def _float(value: Any) -> float | None:
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _int(value: Any) -> int | None:
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _text(value: Any) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def normalize_day_type(raw: str | None) -> str:
    return DAY_TYPES.get((raw or "").strip().lower(), "unknown")


def _coords_consistent(lat: float | None, lon: float | None, stop: dict) -> bool | None:
    """True when `stop.stopCoordenadaX/Y` match `pos` as (lat, lon)."""
    x, y = _float(stop.get("stopCoordenadaX")), _float(stop.get("stopCoordenadaY"))
    if None in (lat, lon, x, y):
        return None
    return abs(lat - x) < 1e-6 and abs(lon - y) < 1e-6


def flatten_route(route_code: str, payload: dict) -> dict[str, list[Row]]:
    """Return {table_name: rows} for one bronze route payload (without version columns)."""
    out: dict[str, list[Row]] = {name: [] for name in TABLES}
    operator = payload.get("negocio") or {}
    out["routes"].append(
        {
            "route_code": route_code,
            "operator_id": _int(operator.get("id")),
            "operator_name": _text(operator.get("nombre")),
            "operator_color": _text(operator.get("color")),
            "operator_url": _text(operator.get("url")),
            "has_ida": bool(payload.get("ida")),
            "has_regreso": bool(payload.get("regreso")),
        }
    )

    for direction in DIRECTIONS:
        data = payload.get(direction)
        if not data:
            continue
        stops = data.get("paraderos") or []
        path = data.get("path") or []
        out["route_directions"].append(
            {
                "route_code": route_code,
                "direction": direction,
                "direction_id": _int(data.get("id")),
                "destination": _text(data.get("destino")),
                "is_itinerary": bool(data.get("itinerario")),
                "stop_count": len(stops),
                "shape_point_count": len(path),
            }
        )
        for sequence, stop in enumerate(stops, start=1):
            pos = stop.get("pos") or [None, None]
            lat, lon = _float(pos[0]), _float(pos[1]) if len(pos) > 1 else None
            registry = stop.get("stop") or {}
            out["route_stops"].append(
                {
                    "route_code": route_code,
                    "direction": direction,
                    "stop_sequence": sequence,
                    "stop_internal_id": _int(stop.get("id")),
                    "stop_code": _text(stop.get("cod")),
                    "stop_simt_code": _text(stop.get("codSimt")),
                    "stop_name": _text(stop.get("name")),
                    "comuna": _text(stop.get("comuna")),
                    "street_axis": _text(stop.get("eje")),
                    "stop_type": _int(stop.get("type")),
                    "lat": lat,
                    "lon": lon,
                    "coords_consistent": _coords_consistent(lat, lon, registry),
                    "stop_registry_id": _int(registry.get("stopId")),
                    "distance": _float(stop.get("distancia")),
                }
            )
        for sequence, point in enumerate(path, start=1):
            out["route_shapes"].append(
                {
                    "route_code": route_code,
                    "direction": direction,
                    "point_sequence": sequence,
                    "lat": _float(point[0]) if point else None,
                    "lon": _float(point[1]) if point and len(point) > 1 else None,
                }
            )
        for schedule in data.get("horarios") or []:
            raw_day = _text(schedule.get("tipoDia"))
            out["schedules"].append(
                {
                    "route_code": route_code,
                    "direction": direction,
                    "day_type": normalize_day_type(raw_day),
                    "day_type_raw": raw_day,
                    "start_time": _text(schedule.get("inicio")),
                    "end_time": _text(schedule.get("fin")),
                }
            )
    return out


def last_of_each_day(files: Iterable[tuple[str, Any]]) -> set[str]:
    """Of the (key, written_at) bronze versions, the last one of each route and day.

    A route can change twice in a day (a manual load, an approved case): Bronze
    keeps both, Silver takes the last so history has one version per date.
    """
    last: dict[tuple[str, str], tuple[Any, str]] = {}
    for key, written_at in files:
        code, fetched, _ = parse_version_key(key)
        candidate = (written_at, key)
        if (code, fetched) not in last or candidate > last[code, fetched]:
            last[code, fetched] = candidate
    return {key for _, key in last.values()}


def parse_version_key(key: str) -> tuple[str, str, str]:
    """Extract (route_code, fetched_date, content_hash) from a bronze version key.

    bronze/redcl/recorrido/codsint=<code>/fetched_date=<date>/<code>_<hash>.json.gz
    """
    from urllib.parse import unquote

    parts = key.split("/")
    code = unquote(next(p for p in parts if p.startswith("codsint=")).split("=", 1)[1])
    fetched = next(p for p in parts if p.startswith("fetched_date=")).split("=", 1)[1]
    digest = parts[-1].removesuffix(".json.gz").rsplit("_", 1)[1]
    return code, fetched, digest
