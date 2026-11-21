import hashlib

from rsd_ingestion.canonical import canonical_json, content_hash


def test_key_order_does_not_change_hash():
    assert content_hash({"a": 1, "b": [1, 2]}) == content_hash({"b": [1, 2], "a": 1})


def test_any_value_change_changes_hash(route_101):
    before = content_hash(route_101)
    route_101["ida"]["paraderos"][0]["name"] += " "
    assert content_hash(route_101) != before


def test_canonical_form_is_compact_utf8():
    assert canonical_json({"b": "ñ", "a": 1}) == '{"a":1,"b":"ñ"}'.encode()


def test_hash_matches_md5_of_canonical_bytes(route_101):
    assert content_hash(route_101) == hashlib.md5(canonical_json(route_101)).hexdigest()
