import json

import pytest

from rsd_ingestion.redcl import CircuitOpenError, RedClClient, RedClError


class ScriptedTransport:
    """Returns pre-scripted responses and records every requested URL."""

    def __init__(self, *responses):
        self.responses = list(responses)
        self.urls: list[str] = []

    def __call__(self, url, timeout):
        self.urls.append(url)
        response = self.responses.pop(0)
        if isinstance(response, Exception):
            raise response
        return response


def ok(payload):
    return 200, json.dumps(payload).encode()


def make_client(transport, clock, **kwargs):
    return RedClClient(transport=transport, sleep=clock.sleep, clock=clock.time, **kwargs)


def test_get_route_builds_url_and_parses_json(clock, route_101):
    transport = ScriptedTransport(ok(route_101))
    client = make_client(transport, clock)

    assert client.get_route("101") == route_101
    assert transport.urls == ["https://www.red.cl/restservice_v2/rest/conocerecorrido?codsint=101"]


def test_list_route_codes(clock, route_codes):
    client = make_client(ScriptedTransport(ok(route_codes)), clock)
    assert client.list_route_codes() == route_codes


def test_requests_are_spaced_by_min_interval(clock):
    transport = ScriptedTransport(ok([]), ok([]), ok([]))
    client = make_client(transport, clock, min_interval=3.0)

    for _ in range(3):
        client.list_route_codes()

    assert clock.sleeps == [3.0, 3.0]


def test_no_wait_when_enough_time_already_passed(clock):
    client = make_client(ScriptedTransport(ok([]), ok([])), clock, min_interval=3.0)
    client.list_route_codes()
    clock.now += 10
    client.list_route_codes()
    assert clock.sleeps == []


def test_retries_with_exponential_backoff_on_retryable_errors(clock):
    transport = ScriptedTransport((503, b""), (429, b""), TimeoutError("slow"), ok(["101"]))
    client = make_client(transport, clock, min_interval=0, backoff_base=5.0, max_retries=3)

    assert client.list_route_codes() == ["101"]
    assert clock.sleeps == [5.0, 10.0, 20.0]


def test_does_not_retry_client_errors(clock):
    transport = ScriptedTransport((404, b""))
    client = make_client(transport, clock, min_interval=0)

    with pytest.raises(RedClError, match="HTTP 404"):
        client.get_route("nope")
    assert len(transport.urls) == 1


def test_gives_up_after_max_retries(clock):
    transport = ScriptedTransport(*[(500, b"")] * 3)
    client = make_client(transport, clock, min_interval=0, max_retries=2)

    with pytest.raises(RedClError, match="HTTP 500"):
        client.list_route_codes()
    assert len(transport.urls) == 3


def test_invalid_json_is_an_error(clock):
    client = make_client(ScriptedTransport((200, b"<html>")), clock)
    with pytest.raises(RedClError, match="invalid JSON"):
        client.list_route_codes()


def test_circuit_opens_after_consecutive_failures(clock):
    transport = ScriptedTransport(*[(404, b"")] * 2)
    client = make_client(transport, clock, min_interval=0, max_consecutive_failures=2)

    for _ in range(2):
        with pytest.raises(RedClError):
            client.get_route("x")
    with pytest.raises(CircuitOpenError):
        client.get_route("x")
    assert len(transport.urls) == 2  # third call never reached the API


def test_success_resets_failure_counter(clock):
    transport = ScriptedTransport((404, b""), ok([]), (404, b""), ok([]))
    client = make_client(transport, clock, min_interval=0, max_consecutive_failures=2)

    for _ in range(2):
        with pytest.raises(RedClError):
            client.get_route("x")
        client.list_route_codes()
