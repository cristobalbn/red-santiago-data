"""HTTP client for the public red.cl endpoints.

The API is third-party and undocumented, so the client is deliberately polite:
- at most one request every `min_interval` seconds (no parallelism),
- identifiable User-Agent,
- bounded retries with exponential backoff on 429 / 5xx / network errors,
- a circuit breaker that stops the whole sweep after consecutive failures.
"""

from __future__ import annotations

import json
import time
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

BASE_URL = "https://www.red.cl/restservice_v2/rest"
USER_AGENT = (
    "red-santiago-data/0.1 (portfolio data project; daily low-rate sweep; "
    "+https://github.com/cristobalbn/red-santiago-data)"
)
RETRYABLE_STATUS = frozenset({429, 500, 502, 503, 504})

# (url, timeout_seconds) -> (status_code, body_bytes)
Transport = Callable[[str, float], tuple[int, bytes]]


class RedClError(Exception):
    """A request could not be completed after retries."""


class CircuitOpenError(RedClError):
    """Too many consecutive failures: stop calling the API."""


def urllib_transport(url: str, timeout: float) -> tuple[int, bytes]:
    request = urllib.request.Request(
        url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"}
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return response.status, response.read()
    except urllib.error.HTTPError as error:
        return error.code, error.read()


@dataclass
class RedClClient:
    transport: Transport = urllib_transport
    min_interval: float = 3.0
    timeout: float = 15.0
    max_retries: int = 3
    backoff_base: float = 5.0
    max_consecutive_failures: int = 5
    sleep: Callable[[float], None] = time.sleep
    clock: Callable[[], float] = time.monotonic
    _last_request_at: float | None = field(default=None, init=False, repr=False)
    _consecutive_failures: int = field(default=0, init=False, repr=False)

    def list_route_codes(self) -> list[str]:
        return self._get_json(f"{BASE_URL}/getservicios/all")

    def get_route(self, code: str) -> dict[str, Any]:
        query = urllib.parse.urlencode({"codsint": code})
        return self._get_json(f"{BASE_URL}/conocerecorrido?{query}")

    def _get_json(self, url: str) -> Any:
        if self._consecutive_failures >= self.max_consecutive_failures:
            raise CircuitOpenError(
                f"{self._consecutive_failures} consecutive failures; refusing to call {url}"
            )
        last_error = ""
        for attempt in range(self.max_retries + 1):
            if attempt:
                self.sleep(self.backoff_base * 2 ** (attempt - 1))
            self._respect_rate_limit()
            try:
                status, body = self.transport(url, self.timeout)
            except (OSError, TimeoutError) as error:  # network errors, timeouts
                last_error = f"network error: {error}"
                continue
            if status == 200:
                try:
                    payload = json.loads(body)
                except json.JSONDecodeError as error:
                    self._record_failure()
                    raise RedClError(f"invalid JSON from {url}: {error}") from error
                self._consecutive_failures = 0
                return payload
            last_error = f"HTTP {status}"
            if status not in RETRYABLE_STATUS:
                break
        self._record_failure()
        raise RedClError(f"GET {url} failed: {last_error}")

    def _respect_rate_limit(self) -> None:
        now = self.clock()
        if self._last_request_at is not None:
            wait = self.min_interval - (now - self._last_request_at)
            if wait > 0:
                self.sleep(wait)
                now = self.clock()
        self._last_request_at = now

    def _record_failure(self) -> None:
        self._consecutive_failures += 1
