"""What makes a red.cl payload anomalous.

Structure is compared with the shape every published route had when the rules
were written; values are compared with the version currently published, so an
oddity that was already there is not reported again.
"""

from __future__ import annotations

import re
from typing import Any

from ..redcl.contracts import DIRECTIONS

Finding = dict[str, str]

_STOP = {
    "cod": "string", "codSimt": "string", "comuna": "string", "distancia": "number",
    "eje": "string", "id": "number", "name": "string", "num": "number", "pos": "array",
    "pos[]": "number", "servicios": "array", "stop": "object", "type": "number",
    "stop.stopCoordenadaX": "string", "stop.stopCoordenadaY": "string", "stop.stopId": "number",
}  # fmt: skip
_DIRECTION = {
    "destino": "string", "horarios": "array", "horarios[]": "object", "horarios[].fin": "string",
    "horarios[].inicio": "string", "horarios[].tipoDia": "string", "id": "number",
    "itinerario": "bool", "paraderos": "array", "paraderos[]": "object", "path": "array",
    "path[]": "array", "path[][]": "number",
    **{f"paraderos[].{path}": kind for path, kind in _STOP.items()},
}  # fmt: skip
SCHEMA: dict[str, str] = {
    "negocio": "object",
    "negocio.color": "string",
    "negocio.id": "number",
    "negocio.nombre": "string",
    "negocio.url": "string",
    "sentido": "object",  # stands for both "ida" and "regreso"
    **{f"sentido.{path}": kind for path, kind in _DIRECTION.items()},
}
_OPTIONAL = {"sentido"}

# Santiago metropolitan region, with margin.
LATITUDES = (-34.3, -32.9)
LONGITUDES = (-71.8, -69.7)
DROP_LIMIT = 0.30
DAY_TYPES = {"lunes a viernes", "sábado", "sabado", "domingo y festivos"}
_TIME = re.compile(r"([01]\d|2[0-3]):[0-5]\d")


def _kind(value: Any) -> str:
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "bool"
    if isinstance(value, int | float):
        return "number"
    if isinstance(value, str):
        return "string"
    return "array" if isinstance(value, list) else "object"


def _fields(prefix: str) -> set[str]:
    """Names the schema expects directly under an object."""
    names = (key[len(prefix) :] for key in SCHEMA if key.startswith(prefix))
    return {name for name in names if not re.search(r"[.\[]", name)}


def structure_tokens(payload: dict) -> set[str]:
    """Differences between the payload's shape and the known schema, as
    stable tokens: `new:<path>`, `missing:<path>`, `type:<path>:<kind>`."""
    tokens: set[str] = set()

    def walk(value: Any, path: str) -> None:
        if isinstance(value, dict):
            prefix = f"{path}." if path else ""
            present = set()
            for key, item in value.items():
                name = "sentido" if not path and key in DIRECTIONS else key
                present.add(name)
                visit(item, f"{prefix}{name}")
            for name in _fields(prefix) - present - _OPTIONAL:
                tokens.add(f"missing:{prefix}{name}")
        elif isinstance(value, list):
            for item in value:
                visit(item, f"{path}[]")

    def visit(value: Any, path: str) -> None:
        expected = SCHEMA.get(path)
        if expected is None:
            tokens.add(f"new:{path}")
        elif _kind(value) != expected:
            tokens.add(f"type:{path}:{_kind(value)}")
        else:
            walk(value, path)

    walk(payload, "")
    return tokens


def describe_token(token: str) -> Finding:
    kind, rest = token.split(":", 1)
    if kind == "new":
        return {"rule": "new_field", "detail": f"Campo nuevo: {rest}"}
    if kind == "missing":
        return {"rule": "missing_field", "detail": f"Falta el campo: {rest}"}
    path, found = rest.rsplit(":", 1)
    return {"rule": "type_changed", "detail": f"Cambió el tipo de {path} a {found}"}


def _directions(payload: dict | None) -> dict[str, dict]:
    if not isinstance(payload, dict):
        return {}
    return {d: payload[d] for d in DIRECTIONS if isinstance(payload.get(d), dict) and payload[d]}


def _list(value: Any) -> list:
    return value if isinstance(value, list) else []


def _inside(point: Any) -> bool:
    try:
        lat, lon = float(point[0]), float(point[1])
    except (TypeError, ValueError, IndexError, KeyError):
        return False
    return LATITUDES[0] <= lat <= LATITUDES[1] and LONGITUDES[0] <= lon <= LONGITUDES[1]


def _defects(payload: dict | None) -> dict[str, int]:
    """How many broken values a payload has, by rule."""
    counts = {"out_of_area": 0, "invalid_schedule": 0, "empty_stop": 0}
    for data in _directions(payload).values():
        for stop in _list(data.get("paraderos")):
            stop = stop if isinstance(stop, dict) else {}
            counts["out_of_area"] += not _inside(stop.get("pos"))
            counts["empty_stop"] += not (stop.get("cod") and stop.get("name"))
        counts["out_of_area"] += sum(not _inside(point) for point in _list(data.get("path")))
        for schedule in _list(data.get("horarios")):
            schedule = schedule if isinstance(schedule, dict) else {}
            valid = str(schedule.get("tipoDia", "")).strip().lower() in DAY_TYPES and all(
                _TIME.fullmatch(str(schedule.get(key, ""))) for key in ("inicio", "fin")
            )
            counts["invalid_schedule"] += not valid
    return counts


_DEFECT_TEXT = {
    "out_of_area": "coordenadas fuera de Santiago",
    "invalid_schedule": "horarios inválidos",
    "empty_stop": "paraderos sin código o nombre",
}


def value_findings(before: dict | None, after: dict) -> list[Finding]:
    """Anomalies the new payload adds with respect to the published one."""
    findings: list[Finding] = []
    old, new = _defects(before), _defects(after)
    for rule, count in new.items():
        if count > old[rule]:
            detail = f"{count - old[rule]} {_DEFECT_TEXT[rule]} más que antes"
            findings.append({"rule": rule, "detail": detail})

    current = _directions(after)
    for direction, data in _directions(before).items():
        if direction not in current:
            detail = f"Desapareció el sentido {direction}"
            findings.append({"rule": "direction_removed", "detail": detail})
            continue
        for key, rule, noun in (
            ("paraderos", "stops_drop", "paraderos"),
            ("path", "path_drop", "puntos de trazado"),
        ):
            was, now = len(_list(data.get(key))), len(_list(current[direction].get(key)))
            if was and (was - now) / was > DROP_LIMIT:
                findings.append({"rule": rule, "detail": f"{direction}: de {was} a {now} {noun}"})
    return findings
