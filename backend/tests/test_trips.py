import logging
from datetime import datetime
from itertools import pairwise
from typing import Any

import httpx
import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from tests.conftest import Provider, sample

ROUTING = "/routing/1/calculateRoute/"
DALLAS = {"lat": 32.7763, "lon": -96.7969}
HOUSTON = {"lat": 29.7608, "lon": -95.3695}
CHICAGO = {"lat": 41.8757, "lon": -87.6243}
DENVER = {"lat": 39.7392, "lon": -104.9849}
MIAMI = {"lat": 25.7743, "lon": -80.1937}
SEATTLE = {"lat": 47.6062, "lon": -122.3321}

pytestmark = pytest.mark.usefixtures("now", "calm_weather")


def plan(api: APIClient, **changes: Any) -> Any:
    trip = {
        "origin": DALLAS,
        "destination": HOUSTON,
        "departure": "2027-01-01T09:00",
        "load_lb": 40000,
    }
    return api.post("/api/v1/trips", {**trip, **changes}, format="json")


def made_up_route(miles: list[tuple[float, float]], hours: float) -> dict[str, Any]:
    """A made-up route through (miles east, miles north) of a point in Kansas."""
    points = [(38 + north / 69.09, -99 + east / 54.44) for east, north in miles]
    encoded = "".join(_encode(points))
    length = sum(
        ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2) ** 0.5 * 1609.344
        for a, b in pairwise(miles)
    )
    return {
        "legs": [{"encodedPolyline": encoded, "encodedPolylinePrecision": 5}],
        "progress": [
            {"pointIndex": 0, "distanceInMeters": 0, "travelTimeInSeconds": 0},
            {
                "pointIndex": len(points) - 1,
                "distanceInMeters": length,
                "travelTimeInSeconds": hours * 3600,
            },
        ],
    }


def _encode(points: list[tuple[float, float]]) -> list[str]:
    characters = []
    last = (0, 0)
    for lat, lon in points:
        current = (round(lat * 1e5), round(lon * 1e5))
        for new, old in zip(current, last, strict=True):
            value = (new - old) << 1
            value = ~value if new < old else value
            while value >= 0x20:
                characters.append(chr((0x20 | (value & 0x1F)) + 63))
                value >>= 5
            characters.append(chr(value + 63))
        last = current
    return characters


def driving_hours(response: Any) -> list[float]:
    return [option["driving_seconds"] / 3600 for option in response.json()["options"]]


def test_offers_three_options_quickest_first(
    api: APIClient, provider: Provider
) -> None:
    provider.answer(ROUTING, sample("route-chicago-denver"))

    response = plan(api, origin=CHICAGO, destination=DENVER, rest_stops=False)

    assert response.status_code == 200
    body = response.json()
    assert body["departure"] == "2027-01-01T15:00:00Z"
    assert body["origin"] == {**CHICAGO, "time_zone": "America/Chicago"}
    assert body["destination"] == {**DENVER, "time_zone": "America/Denver"}
    summaries = [
        {
            key: option[key]
            for key in (
                "id",
                "long_detour",
                "generated",
                "distance_miles",
                "driving_seconds",
                "arrival",
            )
        }
        for option in body["options"]
    ]
    # The arrival is the provider's own: 21:48:06 in Denver.
    assert summaries[0] == {
        "id": 1,
        "long_detour": False,
        "generated": False,
        "distance_miles": 1005.61,
        "driving_seconds": 49686,
        "arrival": "2027-01-02T04:48:06Z",
    }
    assert [s["driving_seconds"] for s in summaries] == [49686, 51825, 58914]
    assert [s["long_detour"] for s in summaries] == [False, False, False]


def test_fills_an_empty_place_with_the_next_fastest_as_a_long_detour(
    api: APIClient, provider: Provider
) -> None:
    # Only one alternative is within 1.4 times the fastest. The provider lists the
    # next fastest last.
    provider.answer(ROUTING, sample("route-dallas-houston"))

    options = plan(api).json()["options"]

    assert [(o["driving_seconds"], o["long_detour"]) for o in options] == [
        (12406, False),
        (16105, False),
        (18885, True),
    ]


def test_long_detour_starts_above_1_4_times_the_fastest(
    api: APIClient, provider: Provider
) -> None:
    provider.answer(
        ROUTING,
        {
            "routes": [
                made_up_route([(0, 0), (100, 0)], 10),
                made_up_route([(0, 0), (50, 20), (100, 0)], 14),
                made_up_route([(0, 0), (50, -20), (100, 0)], 14.01),
            ]
        },
    )

    options = plan(api).json()["options"]

    assert [o["long_detour"] for o in options] == [False, False, True]


def test_drops_options_sharing_more_than_80_percent_with_a_quicker_one(
    api: APIClient, provider: Provider
) -> None:
    def leaving_at(mile: float) -> list[tuple[float, float]]:
        # Follows the quickest road to this mile, then a separate one to 100 miles.
        return [(0, 0), (mile, 0), (mile, 1), (99, 1)]

    provider.answer(
        ROUTING,
        {
            "routes": [
                made_up_route(leaving_at(85), 10.2),
                made_up_route([(0, 0), (100, 0)], 10),
                made_up_route(leaving_at(75), 10.4),
            ]
        },
    )

    assert driving_hours(plan(api)) == [10, 10.4]


def test_returns_fewer_than_three_options_when_no_more_exist(
    api: APIClient, provider: Provider
) -> None:
    provider.answer(ROUTING, {"routes": [made_up_route([(0, 0), (100, 0)], 2)]})

    assert driving_hours(plan(api)) == [2]


def test_shapes_are_simplified_but_keep_both_ends(
    api: APIClient, provider: Provider
) -> None:
    provider.answer(ROUTING, sample("route-dallas-houston"))

    response = plan(api)

    shape = response.json()["options"][0]["shape"]
    assert len(shape) < 1000  # The provider sent 3,187 points.
    assert shape[0] == pytest.approx([-96.797, 32.776], abs=0.005)
    assert shape[-1] == pytest.approx([-95.3695, 29.7608], abs=0.005)


def test_routes_for_a_truck_with_the_total_weight(
    api: APIClient, provider: Provider
) -> None:
    provider.answer(ROUTING, sample("route-dallas-houston"))

    plan(api, load_lb=45000)

    params = provider.requests[0].url.params
    assert params["travelMode"] == "truck"
    assert params["vehicleWeight"] == "36287"  # 80,000 lb in kg
    assert params["departAt"] == "2027-01-01T15:00:00Z"


def test_asks_for_fewer_alternatives_on_very_long_trips(
    api: APIClient, provider: Provider
) -> None:
    provider.answer(ROUTING, sample("route-dallas-houston"))

    plan(api)
    plan(api, origin=SEATTLE, destination=MIAMI)

    asked = [
        request.url.params["maxAlternatives"]
        for request in provider.requests
        if ROUTING in request.url.path
    ]
    assert asked == ["5", "3"]


@pytest.mark.parametrize(
    ("changes", "field", "message"),
    [
        ({"load_lb": 45001}, "load_lb", "Total weight is 80,001 lb"),
        (
            {"load_lb": 30000, "empty_weight_lb": 50001},
            "load_lb",
            "Total weight is 80,001 lb",
        ),
        ({"load_lb": None}, "load_lb", "may not be null"),
        ({"load_lb": -1}, "load_lb", "greater than or equal to 0"),
        ({"empty_weight_lb": 0}, "empty_weight_lb", "greater than or equal to 1"),
        ({"checkpoint_interval_miles": 30}, "checkpoint_interval_miles", "not a valid"),
        ({"rest_stops": "maybe"}, "rest_stops", "valid boolean"),
        ({"origin": None}, "origin", "may not be null"),
        ({"origin": {"lat": 95, "lon": 0}}, "origin.lat", "less than or equal to 90"),
        ({"origin": {"lat": 61.2, "lon": -149.9}}, "origin", "contiguous United"),
        ({"destination": {"lat": 43.65, "lon": -79.38}}, "destination", "contiguous"),
        ({"destination": DALLAS}, "destination", "away from the origin"),
        ({"departure": "tomorrow"}, "departure", "wrong format"),
        ({"departure": "2027-01-01T09:00Z"}, "departure", "wrong format"),
        ({"departure": "2027-01-01T07:49"}, "departure", "has passed"),
        ({"departure": "2027-01-08T08:01"}, "departure", "within 7 days"),
        # The first and last times that can be written.
        ({"departure": "0001-01-01T00:00"}, "departure", "has passed"),
        ({"departure": "9999-12-31T23:00"}, "departure", "within 7 days"),
    ],
)
def test_invalid_input_is_explained_on_its_field(
    api: APIClient,
    provider: Provider,
    changes: dict[str, Any],
    field: str,
    message: str,
) -> None:
    response = plan(api, **changes)

    assert response.status_code == 400
    error = response.json()["error"]
    assert error["code"] == "invalid_input"
    assert list(error["fields"]) == [field]
    assert message in error["fields"][field][0]
    assert provider.requests == []


@pytest.mark.parametrize(
    ("origin", "local", "utc"),
    [
        (DALLAS, "2027-01-08T08:00", "2027-01-08T14:00:00Z"),
        (SEATTLE, "2027-01-01T09:00", "2027-01-01T17:00:00Z"),
        # The form's minute has just passed: leave now.
        (DALLAS, "2027-01-01T07:55", "2027-01-01T14:00:00Z"),
    ],
)
def test_departure_is_read_in_origin_local_time(
    api: APIClient, provider: Provider, origin: Any, local: str, utc: str
) -> None:
    provider.answer(ROUTING, sample("route-dallas-houston"))

    response = plan(api, origin=origin, departure=local)

    assert response.json()["departure"] == utc


def test_departure_in_the_repeated_hour_when_clocks_go_back(
    api: APIClient, provider: Provider, monkeypatch: pytest.MonkeyPatch
) -> None:
    provider.answer(ROUTING, sample("route-dallas-houston"))
    now = datetime.fromisoformat("2027-11-07T01:20:00-06:00")  # The second 01:20.
    monkeypatch.setattr(timezone, "now", lambda: now)

    response = plan(api, departure="2027-11-07T01:30")

    assert response.json()["departure"] == "2027-11-07T07:30:00Z"


def test_says_when_no_truck_route_exists(api: APIClient, provider: Provider) -> None:
    provider.answer(ROUTING, sample("route-no-route"), status=400)

    response = plan(api)

    assert response.status_code == 400
    assert response.json()["error"]["code"] == "no_route"


def test_retries_a_response_that_broke_off(api: APIClient, provider: Provider) -> None:
    provider.fail(
        ROUTING,
        httpx.RemoteProtocolError("incomplete read"),
        then=sample("route-dallas-houston"),
    )

    assert plan(api).status_code == 200


@pytest.mark.parametrize(
    ("status", "body"),
    [
        (429, {"detailedError": {"code": "TooManyRequests", "message": "slow down"}}),
        (400, {"detailedError": {"code": "BAD_INPUT", "message": "bad"}}),
        (502, "Bad gateway"),
        (200, {"routes": [{"legs": []}]}),
    ],
)
def test_routing_failure_is_service_unavailable(
    api: APIClient, provider: Provider, status: int, body: Any
) -> None:
    provider.answer(ROUTING, body, status)

    response = plan(api)

    assert response.status_code == 503
    assert response.json()["error"]["code"] == "service_unavailable"


def test_the_routing_key_is_never_logged(
    api: APIClient, provider: Provider, caplog: pytest.LogCaptureFixture
) -> None:
    provider.answer(ROUTING, sample("route-dallas-houston"))
    with caplog.at_level(logging.INFO):
        plan(api)
        provider.answer(ROUTING, {}, status=500)
        plan(api)

    assert provider.requests[0].url.params["key"] == "test-routing-key"
    assert "TomTom answered 500" in caplog.text
    assert "test-routing-key" not in caplog.text
