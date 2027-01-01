import json
import time
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from unittest.mock import patch

import httpx
import pytest
from django.db import OperationalError, connection
from django.utils import timezone
from rest_framework.test import APIClient

from tests.weather import FORECAST, Answer, forecast

SAMPLES = Path(__file__).parent / "samples"


def sample(name: str) -> Any:
    """A saved response from a live service."""
    return json.loads((SAMPLES / f"{name}.json").read_text())


class Provider:
    """Stands in for every outside service. Tests set the answer and read requests."""

    def __init__(self) -> None:
        self.requests: list[httpx.Request] = []
        self.answers: dict[str, Answer] = {}

    def answer(self, path: str, body: Any, status: int = 200) -> None:
        self.answers[path] = lambda _: httpx.Response(status, json=body)

    def fail(self, path: str, *errors: Exception, then: Any = None) -> None:
        """Raises each error once, then answers."""
        remaining = list(errors)

        def answer(_: httpx.Request) -> httpx.Response:
            if remaining:
                raise remaining.pop(0)
            return httpx.Response(200, json=then)

        self.answers[path] = answer

    def handle(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        for path, answer in self.answers.items():
            if path in request.url.path:
                return answer(request)
        raise AssertionError(f"Unexpected request to {request.url.host}")


@pytest.fixture(autouse=True)
def provider(monkeypatch: pytest.MonkeyPatch) -> Provider:
    """Used by every test, so none can reach a live service."""
    provider = Provider()
    monkeypatch.setattr(
        httpx.HTTPTransport,
        "handle_request",
        lambda _, request: provider.handle(request),
    )
    monkeypatch.setattr(time, "sleep", lambda _: None)  # Retries don't wait.
    return provider


@pytest.fixture
def calm_weather(provider: Provider) -> None:
    provider.answers[FORECAST] = forecast()


class Clock:
    """Stands still, except when a test moves it."""

    def __init__(self) -> None:
        self.now = datetime(2027, 1, 1, 14, tzinfo=UTC)
        self._started = time.monotonic()

    def skip(self, **amount: float) -> None:
        self.now += timedelta(**amount)

    def monotonic(self) -> float:
        start = datetime(2027, 1, 1, 14, tzinfo=UTC)
        return self._started + (self.now - start).total_seconds()


@pytest.fixture(autouse=True)
def clock(monkeypatch: pytest.MonkeyPatch) -> Clock:
    """Friday 1 January 2027, 08:00 in Dallas and Chicago."""
    clock = Clock()
    monkeypatch.setattr(timezone, "now", lambda: clock.now)
    monkeypatch.setattr(time, "monotonic", clock.monotonic)
    return clock


@pytest.fixture
def now(clock: Clock) -> datetime:
    return clock.now


@pytest.fixture(autouse=True)
def database_not_paused(monkeypatch: pytest.MonkeyPatch) -> None:
    """One test's database failure must not affect the next."""
    monkeypatch.setattr("store.database._paused_until", 0.0)


@pytest.fixture
def api(db: None) -> APIClient:
    return APIClient(raise_request_exception=False)


@pytest.fixture
def database_down(db: None) -> Iterator[None]:
    error = OperationalError("connection refused")
    with patch.object(connection, "cursor", side_effect=error):
        yield
