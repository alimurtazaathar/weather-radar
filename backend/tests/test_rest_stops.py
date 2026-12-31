"""Rest Stops in a trip's response, and the arrival times they delay."""

from datetime import datetime, timedelta
from typing import Any

import pytest
from rest_framework.test import APIClient

from tests.conftest import Provider
from tests.test_trip_weather import forecast_requests, routes
from tests.test_trips import made_up_route, plan
from tests.weather import FORECAST, asked_hours, forecast

pytestmark = pytest.mark.usefixtures("now", "calm_weather")

HALF_HOUR = 30 * 60
TEN_HOURS = 10 * 60 * 60


def hours_east(hours: float) -> dict[str, Any]:
    """A route at 50 mph, so every Checkpoint 50 miles apart is an hour's drive."""
    return made_up_route([(0, 0), (50 * hours, 0)], hours)


def first_option(api: APIClient, **changes: Any) -> dict[str, Any]:
    body = plan(api, checkpoint_interval_miles=50, **changes).json()
    option: dict[str, Any] = body["options"][0]
    return option


def arrivals(option: dict[str, Any]) -> dict[float, str]:
    return {c["mile"]: c["arrival"] for c in option["checkpoints"]}


def test_rests_30_minutes_after_8_hours_of_driving(
    api: APIClient, provider: Provider
) -> None:
    routes(provider, hours_east(10))

    option = first_option(api)

    (stop,) = option["rest_stops"]
    assert stop["lat"] == pytest.approx(38, abs=0.001)
    assert stop["lon"] == pytest.approx(-99 + 400 / 54.44, abs=0.001)
    assert {k: v for k, v in stop.items() if k not in ("lat", "lon")} == {
        "mile": 400,
        "start": "2027-01-01T23:00:00Z",
        "end": "2027-01-01T23:30:00Z",
        "duration_seconds": HALF_HOUR,
        "time_zone": "America/Chicago",
        "reason": "30 minutes off after 8 hours of driving",
        "rule": "49 CFR 395.3(a)(3)(ii)",
    }
    # The truck reaches the Checkpoint at the Rest Stop before it rests.
    assert arrivals(option)[400] == "2027-01-01T23:00:00Z"
    assert arrivals(option)[450] == "2027-01-02T00:30:00Z"
    assert option["arrival"] == "2027-01-02T01:30:00Z"
    assert option["driving_seconds"] == 10 * 60 * 60
    assert option["rest_seconds"] == HALF_HOUR


def test_rests_10_hours_after_11_hours_of_driving(
    api: APIClient, provider: Provider
) -> None:
    routes(provider, hours_east(12))

    option = first_option(api)

    _, stop = option["rest_stops"]
    assert stop["mile"] == 550
    assert stop["start"] == "2027-01-02T02:30:00Z"
    assert stop["end"] == "2027-01-02T12:30:00Z"
    assert stop["duration_seconds"] == TEN_HOURS
    assert stop["reason"] == "10 hours off after 11 hours of driving"
    assert stop["rule"] == "49 CFR 395.3(a)(3)(i)"
    assert option["arrival"] == "2027-01-02T13:30:00Z"


@pytest.mark.parametrize(
    ("hours", "miles"),
    [(8, []), (8.01, [400]), (11, [400]), (11.01, [400, 550])],
)
def test_no_rest_stop_when_the_trip_ends_at_a_limit(
    api: APIClient, provider: Provider, hours: float, miles: list[int]
) -> None:
    routes(provider, hours_east(hours))

    option = first_option(api)

    assert [stop["mile"] for stop in option["rest_stops"]] == miles


def test_10_hours_off_resets_both_counts_on_a_trip_of_several_days(
    api: APIClient, provider: Provider
) -> None:
    routes(provider, hours_east(23))

    option = first_option(api)

    assert [
        (stop["mile"], stop["duration_seconds"]) for stop in option["rest_stops"]
    ] == [
        (400, HALF_HOUR),
        (550, TEN_HOURS),
        # 8 and 11 hours after the 10-hour Rest Stop.
        (950, HALF_HOUR),
        (1100, TEN_HOURS),
    ]
    assert option["driving_seconds"] == 23 * 60 * 60
    assert option["rest_seconds"] == 21 * 60 * 60
    assert option["arrival"] == "2027-01-03T11:00:00Z"
    # The forecast covers the hour after the last arrival.
    ends = [asked_hours(request)[1] for request in forecast_requests(provider)]
    assert min(ends) == datetime.fromisoformat("2027-01-03T12:00Z")
    assert all(c["level"] == "low" for c in option["checkpoints"])


def test_a_team_driver_can_switch_rest_stops_off(
    api: APIClient, provider: Provider
) -> None:
    routes(provider, hours_east(23))

    option = first_option(api, rest_stops=False)

    assert option["rest_stops"] == []
    assert option["rest_seconds"] == 0
    assert option["arrival"] == "2027-01-02T14:00:00Z"


def test_a_rest_stop_can_change_the_risk_level(
    api: APIClient, provider: Provider
) -> None:
    # Heavy snow only between 12:00 and 14:00 on the second day.
    storm = datetime.fromisoformat("2027-01-02T12:00Z")
    provider.answers[FORECAST] = forecast(
        lambda lat, lon, stamp: {
            "snowfall": 2.5 if timedelta() < stamp - storm <= timedelta(hours=2) else 0
        }
    )
    routes(provider, hours_east(11.5))

    resting = first_option(api)["checkpoints"][-1]
    nonstop = first_option(api, rest_stops=False)["checkpoints"][-1]

    assert (nonstop["arrival"], nonstop["level"]) == ("2027-01-02T02:30:00Z", "low")
    assert (resting["arrival"], resting["level"]) == (
        "2027-01-02T13:00:00Z",
        "severe",
    )


def test_ranking_counts_rest_but_a_long_detour_does_not(
    api: APIClient, provider: Provider
) -> None:
    north = made_up_route([(0, 0), (0, 100), (400, 100), (400, 0)], 11.1)
    routes(provider, hours_east(8), north)

    body = plan(api).json()

    # 11.1 hours is under 1.4 times 8, though 21.6 with rest is far above it.
    assert [option["long_detour"] for option in body["options"]] == [False, False]
    assert body["recommendation"]["option_id"] == 1
    assert body["recommendation"]["reason"] == (
        "Same risk as the next-best route and 13 h 36 min faster; also the fastest"
    )
