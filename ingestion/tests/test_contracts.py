import copy

import pytest

from rsd_ingestion.redcl import ContractError, validate_route, validate_route_codes


def test_real_fixtures_satisfy_contract(route_101, route_codes):
    assert validate_route(route_101) is route_101
    assert validate_route_codes(route_codes) is route_codes
    assert len(route_codes) == 418


@pytest.mark.parametrize(
    "payload, message",
    [
        ([], "non-empty"),
        ({"a": 1}, "JSON array"),
        (["101", ""], "non-empty string"),
        (["101", "101"], "duplicated"),
    ],
)
def test_invalid_route_codes(payload, message):
    with pytest.raises(ContractError, match=message):
        validate_route_codes(payload)


def test_route_missing_top_level_key(route_101):
    del route_101["negocio"]
    with pytest.raises(ContractError, match="route is missing keys: negocio"):
        validate_route(route_101)


def test_route_without_any_direction(route_101):
    route_101["ida"] = {}
    route_101["regreso"] = {}
    with pytest.raises(ContractError, match="neither"):
        validate_route(route_101)


def test_single_direction_route_is_valid(route_101):
    route_101["regreso"] = {}
    validate_route(route_101)


def test_one_way_route_without_direction_key_is_valid(route_101):
    del route_101["ida"]
    validate_route(route_101)


def test_empty_payload_is_rejected():
    with pytest.raises(ContractError, match="empty payload"):
        validate_route({})


def test_stop_missing_key(route_101):
    broken = copy.deepcopy(route_101)
    del broken["ida"]["paraderos"][3]["cod"]
    with pytest.raises(ContractError, match=r"ida.paraderos\[3\] is missing keys: cod"):
        validate_route(broken)


def test_empty_stop_list(route_101):
    route_101["regreso"]["paraderos"] = []
    with pytest.raises(ContractError, match=r"regreso\.paraderos"):
        validate_route(route_101)
