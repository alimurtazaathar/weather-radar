"""Slow, busy and failing services end in a clear answer, in time and without keys."""

import logging
from collections.abc import Callable

import httpx
import pytest
from rest_framework.test import APIClient

from tests.conftest import Clock, Provider, sample
from tests.test_places import SEARCH
from tests.test_trip_weather import STRAIGHT, forecast_requests, routes
from tests.test_trips import ROUTING, made_up_route, plan
from tests.weather import FORECAST, forecast

pytestmark = pytest.mark.usefixtures("calm_weather")

# The limit of 100 seconds, plus three overlapping requests of 14 seconds each, which
# the test clock counts one after another.
LONGEST_TRIP_S = 142


def test_slow_services_end_in_a_clear_failure_in_time(
    api: APIClient, provider: Provider, clock: Clock
) -> None:
    started = clock.now
    long_route = made_up_route([(0, 0), (900, 0), (900, 900), (1800, 900)], 50)

    def slow(seconds: int, answer: httpx.Response) -> httpx.Response:
        clock.skip(seconds=seconds)
        return answer

    # Requests for extra routes overlap, so the clock counts only the first.
    provider.answers[ROUTING] = lambda request: (
        httpx.Response(400, json={"detailedError": {"code": "NO_ROUTE_FOUND"}})
        if "circle" in request.url.path
        else slow(39, httpx.Response(200, json={"routes": [long_route]}))
    )
    provider.answers[FORECAST] = lambda _: slow(14, httpx.Response(502))

    response = plan(api, checkpoint_interval_miles=10)

    assert response.status_code == 503
    assert response.json()["error"]["code"] == "service_unavailable"
    assert (clock.now - started).total_seconds() <= LONGEST_TRIP_S


def test_a_response_that_trickles_in_is_cut_off(
    api: APIClient, provider: Provider, clock: Clock
) -> None:
    class Trickle(httpx.SyncByteStream):
        def __iter__(self):  # type: ignore[no-untyped-def]
            for _ in range(1000):
                clock.skip(seconds=5)
                yield b" "

    started = clock.now
    provider.answers[ROUTING] = lambda _: httpx.Response(200, stream=Trickle())

    assert plan(api).status_code == 503
    assert (clock.now - started).total_seconds() <= 50


def test_waits_out_a_short_weather_limit(api: APIClient, provider: Provider) -> None:
    limited = [
        httpx.Response(
            429,
            json={"reason": "Minutely API request limit exceeded."},
            headers={"Retry-After": "5"},
        )
    ]
    working = forecast()
    provider.answers[FORECAST] = lambda request: (
        limited.pop() if limited else working(request)
    )
    routes(provider, made_up_route(STRAIGHT, 2))

    assert plan(api).status_code == 200


def test_doesnt_wait_out_a_long_weather_limit(
    api: APIClient, provider: Provider
) -> None:
    provider.answers[FORECAST] = lambda _: httpx.Response(
        429,
        json={"reason": "Hourly API request limit exceeded."},
        headers={"Retry-After": "1800"},
    )
    routes(provider, made_up_route(STRAIGHT, 2))

    assert plan(api).status_code == 503
    assert len(forecast_requests(provider)) == 1


@pytest.mark.parametrize("status", [429, 503])
def test_tries_routing_and_search_once_more_when_busy(
    api: APIClient, provider: Provider, status: int
) -> None:
    def busy_once(body: object) -> Callable[[httpx.Request], httpx.Response]:
        answers = [httpx.Response(200, json=body), httpx.Response(status, json={})]
        return lambda _: answers.pop()

    provider.answers[ROUTING] = busy_once(sample("route-dallas-houston"))
    provider.answers[SEARCH] = busy_once(sample("search-cities"))

    assert plan(api).status_code == 200
    assert api.get("/api/v1/places", {"q": "houston"}).status_code == 200


def test_retries_are_few(api: APIClient, provider: Provider) -> None:
    provider.answer(ROUTING, {}, status=503)
    plan(api)
    assert len(provider.requests) == 2

    routes(provider, made_up_route(STRAIGHT, 2))
    provider.answers[FORECAST] = lambda _: httpx.Response(503)
    plan(api)
    assert len(forecast_requests(provider)) == 3


@pytest.mark.parametrize("path", [ROUTING, SEARCH, FORECAST])
@pytest.mark.parametrize(
    "answer",
    [
        lambda request: httpx.Response(500, text=f"failed: {request.url}"),
        lambda request: httpx.Response(403, json={"error": str(request.url)}),
        lambda request: httpx.Response(200, text=f"not JSON {request.url}"),
        lambda request: _raise(httpx.ConnectError(f"no route to {request.url}")),
        lambda request: _raise(RuntimeError("bug")),
    ],
)
def test_keys_never_leave_the_server(
    api: APIClient,
    provider: Provider,
    caplog: pytest.LogCaptureFixture,
    path: str,
    answer: Callable[[httpx.Request], httpx.Response],
) -> None:
    routes(provider, made_up_route(STRAIGHT, 2))
    provider.answers[path] = answer

    with caplog.at_level(logging.INFO):
        response = (
            api.get("/api/v1/places", {"q": "houston"}) if path == SEARCH else plan(api)
        )

    assert response.status_code in (500, 503)
    assert "test-routing-key" not in response.content.decode()
    assert "test-routing-key" not in caplog.text


def _raise(error: Exception) -> httpx.Response:
    raise error
