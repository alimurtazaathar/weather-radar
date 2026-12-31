"""A database that accepts connections but never answers a query."""

import socket
import struct
import threading
import time
from collections.abc import Iterator

import pytest
from django.db import connections
from django.db.utils import ConnectionHandler
from rest_framework.test import APIClient

from tests.conftest import Provider, sample
from tests.test_places import SEARCH
from tests.test_trip_weather import STRAIGHT, routes
from tests.test_trips import made_up_route, plan

pytestmark = pytest.mark.usefixtures("now", "calm_weather")

# Real time, as the wait is on a real socket.
TIME_LIMIT_S = 0.5
LONGEST_WAIT_S = 2


class SilentDatabase:
    """Speaks just enough of Postgres's protocol to let a client in."""

    def __init__(self, time_zone: str) -> None:
        self.time_zone = time_zone
        self.accepted = 0
        self.closed = threading.Semaphore(0)
        self._server = socket.create_server(("127.0.0.1", 0))
        self.port = self._server.getsockname()[1]
        threading.Thread(target=self._accept, daemon=True).start()

    def stop(self) -> None:
        self._server.close()

    def _accept(self) -> None:
        while True:
            try:
                client, _ = self._server.accept()
            except OSError:
                return
            self.accepted += 1
            threading.Thread(target=self._serve, args=(client,), daemon=True).start()

    def _serve(self, client: socket.socket) -> None:
        with client:
            client.recv(4096)
            settings = {"server_version": "17.0", "TimeZone": self.time_zone}
            client.sendall(
                _message(b"R", struct.pack("!i", 0))
                + b"".join(
                    _message(b"S", f"{name}\0{value}\0".encode())
                    for name, value in settings.items()
                )
                + _message(b"Z", b"I")
            )
            try:
                while client.recv(4096):
                    pass
            except OSError:
                pass
        self.closed.release()


def _message(kind: bytes, body: bytes) -> bytes:
    return kind + struct.pack("!i", len(body) + 4) + body


# In another time zone, Django already sends a query while it connects.
@pytest.fixture(params=["UTC", "America/Chicago"])
def silent_database(
    request: pytest.FixtureRequest, api: APIClient
) -> Iterator[SilentDatabase]:
    database = SilentDatabase(request.param)
    usual = connections["default"]
    connections["default"] = ConnectionHandler(
        {
            "default": {
                "ENGINE": "django.db.backends.postgresql",
                "HOST": "127.0.0.1",
                "PORT": database.port,
                "NAME": "postgres",
                "USER": "test",
                "OPTIONS": {
                    "sslmode": "disable",
                    "gssencmode": "disable",
                    "connect_timeout": 2,
                },
            }
        }
    )["default"]
    yield database
    connections["default"].close()
    connections["default"] = usual
    database.stop()


@pytest.fixture(autouse=True)
def short_limit(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("store.database._TIME_LIMIT_S", TIME_LIMIT_S)


@pytest.fixture(autouse=True)
def working_services(provider: Provider) -> None:
    routes(provider, made_up_route(STRAIGHT, 2))
    provider.answer(SEARCH, sample("search-cities"))


@pytest.mark.parametrize("endpoint", ["health", "places", "trips"])
def test_requests_go_on_in_time_and_leave_no_connection(
    api: APIClient, silent_database: SilentDatabase, endpoint: str
) -> None:
    started = time.perf_counter()

    if endpoint == "trips":
        response = plan(api)
    else:
        response = api.get(f"/api/v1/{endpoint}", {"q": "houston"})

    assert time.perf_counter() - started < LONGEST_WAIT_S
    assert response.status_code == 200
    if endpoint == "health":
        assert response.json() == {"status": "ok", "database": "down"}
    assert silent_database.accepted
    for _ in range(silent_database.accepted):
        assert silent_database.closed.acquire(timeout=1)
