"""Minimal contract checks for red.cl payloads.

Bronze keeps the raw payload untouched, but a payload that breaks the expected
shape must be flagged before it is stored, so format changes are caught early.
Deep data-quality rules (coordinates, schedules, duplicates) live in Silver.
"""

from typing import Any

DIRECTIONS = ("ida", "regreso")
DIRECTION_KEYS = ("id", "horarios", "paraderos", "path", "destino")
STOP_KEYS = ("id", "cod", "name", "comuna", "pos", "stop")


class ContractError(ValueError):
    """Payload does not match the expected structure."""


def validate_route_codes(payload: Any) -> list[str]:
    if not isinstance(payload, list) or not payload:
        raise ContractError("route list must be a non-empty JSON array")
    if not all(isinstance(code, str) and code.strip() for code in payload):
        raise ContractError("every route code must be a non-empty string")
    if len(set(payload)) != len(payload):
        raise ContractError("route list contains duplicated codes")
    return payload


def validate_route(payload: Any) -> dict[str, Any]:
    if not isinstance(payload, dict):
        raise ContractError("route payload must be a JSON object")
    if not payload:
        raise ContractError("empty payload: the route is listed but has no data")
    # One-way routes omit the missing direction entirely (observed in production).
    _require(payload, ("negocio",), "route")
    if not isinstance(payload["negocio"], dict):
        raise ContractError("negocio must be an object")
    present = [d for d in DIRECTIONS if payload.get(d)]
    if not present:
        raise ContractError("route has neither 'ida' nor 'regreso'")
    for direction in present:
        data = payload[direction]
        _require(data, DIRECTION_KEYS, direction)
        if not isinstance(data["paraderos"], list) or not data["paraderos"]:
            raise ContractError(f"{direction}.paraderos must be a non-empty list")
        for key, kind in (("path", list), ("horarios", dict)):
            if not isinstance(data[key], list):
                raise ContractError(f"{direction}.{key} must be a list")
            if not all(isinstance(entry, kind) for entry in data[key]):
                raise ContractError(f"{direction}.{key} has entries of the wrong type")
        for index, stop in enumerate(data["paraderos"]):
            where = f"{direction}.paraderos[{index}]"
            _require(stop, STOP_KEYS, where)
            if not isinstance(stop["pos"], list) or not isinstance(stop["stop"], dict):
                raise ContractError(f"{where} has an invalid pos or stop")
    return payload


def _require(obj: Any, keys: tuple[str, ...], where: str) -> None:
    if not isinstance(obj, dict):
        raise ContractError(f"{where} must be an object")
    missing = [key for key in keys if key not in obj]
    if missing:
        raise ContractError(f"{where} is missing keys: {', '.join(missing)}")
