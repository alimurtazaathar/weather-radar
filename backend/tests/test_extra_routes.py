"""Trips where the routing service returns fewer than three distinct Route Options."""

import re
import threading
import time
from collections.abc import Callable
from typing import Any

import httpx
import pytest
from rest_framework.test import APIClient

from planner import extra_routes
from tests.conftest import Clock, Provider, sample
from tests.test_trips import ROUTING, driving_hours, made_up_route, plan

THROUGH = "circle("

pytestmark = pytest.mark.usefixtures("now", "calm_weather")

# The quickest road runs 100 miles east along this latitude, starting here.
START = (38, -99)
QUICKEST = made_up_route([(0, 0), (100, 0)], 2)


def answer_through(
    provider: Provider, route: Callable[[float, float], dict[str, Any] | None]
) -> None:
    """Answers requests through a point, given its miles east and north of the start.

    None means that no truck route exists.
    """

    def answer(request: httpx.Request) -> httpx.Response:
        match = re.search(r"circle\(([-.\d]+),([-.\d]+),\d+\)", request.url.path)
        assert match
        lat, lon = map(float, match.groups())
        found = route((lon - START[1]) * 54.44, (lat - START[0]) * 69.09)
        if found is None:
            return httpx.Response(400, json=sample("route-no-route"))
        return httpx.Response(200, json={"routes": [found]})

    provider.answers = {THROUGH: answer, **provider.answers}


def past(east: float, north: float, hours: float) -> dict[str, Any]:
    return made_up_route([(0, 0), (east, north), (100, 0)], hours)


def requests_through(provider: Provider) -> list[httpx.Request]:
    return [r for r in provider.requests if THROUGH in r.url.path]


def generated(response: Any) -> list[bool]:
    return [option["generated"] for option in response.json()["options"]]


def test_fills_empty_places_with_routes_through_points_on_both_sides(
    api: APIClient, provider: Provider
) -> None:
    provider.answer(ROUTING, {"routes": [QUICKEST]})
    points = []

    def route(east: float, north: float) -> dict[str, Any]:
        points.append((east, north))
        return past(east, north, 2.4 if north > 0 and east < 50 else 3)

    answer_through(provider, route)

    response = plan(api)

    assert driving_hours(response) == [2, 2.4, 3]
    assert generated(response) == [False, True, True]
    assert [o["long_detour"] for o in response.json()["options"]] == [
        False,
        False,
        True,
    ]
    assert {north > 0 for _, north in points} == {True, False}
    assert len({round(east) for east, _ in points}) == 2


def test_extra_requests_are_for_the_same_truck_and_capped(
    api: APIClient, provider: Provider
) -> None:
    provider.answer(ROUTING, {"routes": [QUICKEST]})
    answer_through(provider, lambda east, north: None)

    plan(api)

    requests = requests_through(provider)
    assert len(requests) == 4
    for name in ("travelMode", "vehicleWeight", "departAt"):
        assert {r.url.params[name] for r in requests} == {
            provider.requests[0].url.params[name]
        }


def test_makes_no_extra_requests_when_three_distinct_options_exist(
    api: APIClient, provider: Provider
) -> None:
    # The third is a Long Detour, which still counts.
    provider.answer(ROUTING, sample("route-dallas-houston"))

    response = plan(api)

    assert requests_through(provider) == []
    assert generated(response) == [False, False, False]


def test_drops_extra_routes_that_mostly_follow_a_quicker_one(
    api: APIClient, provider: Provider
) -> None:
    provider.answer(ROUTING, {"routes": [QUICKEST]})
    answer_through(
        provider,
        lambda east, north: (
            past(east, north, 2.5)
            if north > 0
            else made_up_route([(0, 0), (90, 0), (90, -1), (99, -1)], 2.2)
        ),
    )

    response = plan(api)

    # Both routes to the north are near each other for less than 80% of their length.
    assert driving_hours(response) == [2, 2.5, 2.5]


def test_drops_extra_routes_that_double_back(
    api: APIClient, provider: Provider
) -> None:
    provider.answer(ROUTING, {"routes": [QUICKEST]})
    answer_through(
        provider,
        lambda east, north: (
            # Leaves a separate road for a side road, and returns the same way.
            made_up_route(
                [(0, 0), (10, 10), (50, 10), (50, 30), (50, 10), (100, 0)], 2.3
            )
            if north > 0
            else None
        ),
    )

    assert driving_hours(plan(api)) == [2]


def test_keeps_the_extra_routes_that_worked_when_others_fail(
    api: APIClient, provider: Provider
) -> None:
    provider.answer(ROUTING, {"routes": [QUICKEST]})

    def route(east: float, north: float) -> dict[str, Any] | None:
        if east > 50:
            raise httpx.ConnectTimeout("too slow")
        return past(east, north, 2.5) if north > 0 else None

    answer_through(provider, route)

    response = plan(api)

    assert response.status_code == 200
    assert driving_hours(response) == [2, 2.5]
    assert generated(response) == [False, True]


@pytest.mark.parametrize(
    ("status", "body"),
    [
        (429, sample("route-no-route")),
        (502, "Bad gateway"),
        (200, {"routes": []}),
        (200, {"routes": [{"legs": []}]}),
    ],
)
def test_the_trip_succeeds_when_every_extra_request_fails(
    api: APIClient, provider: Provider, status: int, body: Any
) -> None:
    provider.answer(THROUGH, body, status)
    provider.answer(ROUTING, {"routes": [QUICKEST]})

    response = plan(api)

    assert response.status_code == 200
    assert driving_hours(response) == [2]


def test_does_not_wait_long_for_extra_routes(
    api: APIClient, provider: Provider, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(extra_routes, "_LONGEST_WAIT_S", 0.3)
    provider.answer(ROUTING, {"routes": [QUICKEST]})
    release = threading.Event()

    def route(east: float, north: float) -> dict[str, Any]:
        if north < 0:
            release.wait(5)
        return past(east, north, 2.5)

    answer_through(provider, route)

    started = time.monotonic()
    try:
        response = plan(api)
        waited = time.monotonic() - started
    finally:
        release.set()

    assert waited < 3
    assert driving_hours(response) == [2, 2.5, 2.5]


def test_waits_for_a_slow_extra_route_when_there_is_time(
    api: APIClient, provider: Provider, clock: Clock
) -> None:
    provider.answer(ROUTING, {"routes": [QUICKEST]})

    def route(east: float, north: float) -> dict[str, Any] | None:
        if north < 0 or east > 50:
            return None
        clock.skip(seconds=15)
        return past(east, north, 2.5)

    answer_through(provider, route)

    assert driving_hours(plan(api)) == [2, 2.5]


def test_leaves_time_for_the_forecasts_after_slow_routing(
    api: APIClient, provider: Provider, clock: Clock
) -> None:
    answers = [
        (39, httpx.Response(200, json={"routes": [QUICKEST]})),
        (14, httpx.Response(503, json={})),
    ]

    def slow(_: httpx.Request) -> httpx.Response:
        seconds, response = answers.pop()
        clock.skip(seconds=seconds)
        return response

    provider.answers[ROUTING] = slow
    answer_through(provider, lambda east, north: past(east, north, 2.5))

    response = plan(api)

    assert driving_hours(response) == [2]
    assert requests_through(provider) == []
