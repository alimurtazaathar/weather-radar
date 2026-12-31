"""Checkpoints, forecasts, risk and the recommendation in a trip's response."""

from datetime import datetime, timedelta
from itertools import pairwise
from typing import Any

import httpx
import pytest
from rest_framework.test import APIClient

from tests.conftest import Provider, sample
from tests.test_trips import (
    CHICAGO,
    DENVER,
    MIAMI,
    ROUTING,
    SEATTLE,
    made_up_route,
    plan,
)
from tests.weather import (
    CALM,
    FORECAST,
    Answer,
    asked_hours,
    asked_locations,
    forecast,
)

pytestmark = pytest.mark.usefixtures("now", "calm_weather")

# Trips leave at 15:00 UTC, which is 09:00 in Dallas.
STRAIGHT = [(0.0, 0.0), (100.0, 0.0)]
NORTHERN = [(0.0, 0.0), (0.0, 50.0), (100.0, 50.0), (100.0, 0.0)]


def routes(provider: Provider, *found: dict[str, Any]) -> None:
    provider.answer(ROUTING, {"routes": list(found)})


def forecast_requests(provider: Provider) -> list[httpx.Request]:
    return [r for r in provider.requests if FORECAST in r.url.path]


def at(hour: int, minute: int = 0) -> str:
    return f"2027-01-01T{hour:02}:{minute:02}:00Z"


def test_checkpoints_sit_at_the_interval_and_at_both_ends(
    api: APIClient, provider: Provider
) -> None:
    routes(provider, made_up_route([(0, 0), (60, 0)], 1))

    option = plan(api).json()["options"][0]

    checkpoints = option["checkpoints"]
    assert [c["mile"] for c in checkpoints] == [0, 25, 50, 60]
    assert [c["segment_miles"] for c in checkpoints] == [12.5, 25, 17.5, 5]
    assert option["distance_miles"] == 60
    assert checkpoints[1]["lat"] == pytest.approx(38, abs=0.001)
    assert checkpoints[1]["lon"] == pytest.approx(-99 + 25 / 54.44, abs=0.001)


@pytest.mark.parametrize(
    ("interval", "miles"),
    # No second Checkpoint where the last one already is the destination.
    [(10, [*range(0, 101, 10)]), (25, [0, 25, 50, 75, 100]), (50, [0, 50, 100])],
)
def test_the_driver_chooses_the_interval(
    api: APIClient, provider: Provider, interval: int, miles: list[int]
) -> None:
    routes(provider, made_up_route(STRAIGHT, 2))

    option = plan(api, checkpoint_interval_miles=interval).json()["options"][0]

    assert [c["mile"] for c in option["checkpoints"]] == miles


def test_segments_add_up_on_a_real_route(api: APIClient, provider: Provider) -> None:
    provider.answer(ROUTING, sample("route-chicago-denver"))

    options = plan(api, origin=CHICAGO, destination=DENVER).json()["options"]

    for option in options:
        length = option["distance_miles"]
        checkpoints = option["checkpoints"]
        assert sum(c["segment_miles"] for c in checkpoints) == pytest.approx(
            length, abs=0.02
        )
        assert sum(option["risk"]["miles"].values()) == pytest.approx(length, abs=0.02)
        # Segments also cover the drawn shape from end to end.
        ranges = [c["shape_range"] for c in checkpoints]
        assert ranges[0][0] == 0
        assert ranges[-1][1] == len(option["shape"]) - 1
        assert all(a[1] == b[0] for a, b in pairwise(ranges))


def test_arrivals_follow_the_providers_timing(
    api: APIClient, provider: Provider
) -> None:
    # Two hours for the first half and one for the second, not one average speed.
    route = made_up_route([(0, 0), (50, 0), (100, 0)], 3)
    halfway = {
        "pointIndex": 1,
        "distanceInMeters": 50 * 1609.344,
        "travelTimeInSeconds": 7200,
    }
    route["progress"].insert(1, halfway)
    routes(provider, route)

    option = plan(api).json()["options"][0]

    assert [c["arrival"] for c in option["checkpoints"]] == [
        at(15),
        at(16),
        at(17),
        at(17, 30),
        at(18),
    ]
    assert option["arrival"] == at(18)


def test_checkpoints_carry_their_own_time_zone(
    api: APIClient, provider: Provider
) -> None:
    routes(provider, made_up_route([(0, 0), (-250, 0)], 5))

    checkpoints = plan(api, checkpoint_interval_miles=50).json()["options"][0][
        "checkpoints"
    ]

    assert checkpoints[0]["time_zone"] == "America/Chicago"
    assert checkpoints[-1]["time_zone"] == "America/Denver"


def test_a_route_may_pass_through_canada(api: APIClient, provider: Provider) -> None:
    routes(provider, made_up_route([(0, 0), (950, 380)], 20))

    checkpoints = plan(api).json()["options"][0]["checkpoints"]

    assert checkpoints[-1]["time_zone"] == "America/Toronto"


def test_uses_the_forecast_for_the_arrival_time(
    api: APIClient, provider: Provider
) -> None:
    def changing(lat: float, lon: float, stamp: datetime) -> dict[str, float | None]:
        return {
            "wind_speed_10m": {15: 10, 16: 20, 17: 40}.get(stamp.hour, 0),
            "wind_gusts_10m": {15: 11, 16: 22, 17: 33}.get(stamp.hour, 0),
            "rain": {15: 0.9, 16: 0.02, 17: 0.05}.get(stamp.hour, 0),
            "showers": {15: 0.9, 16: 0.01, 17: 0.07}.get(stamp.hour, 0),
            "snowfall": {15: 9, 16: 0.1, 17: 0.2}.get(stamp.hour, 0),
        }

    provider.answers[FORECAST] = forecast(changing)
    routes(provider, made_up_route([(0, 0), (75, 0)], 1.5))

    checkpoints = plan(api).json()["options"][0]["checkpoints"]

    names = ("arrival", "wind_mph", "gust_mph", "rain_in", "snow_in")
    # Rain, snow and gusts are stamped at the end of the hour they describe.
    assert [tuple(c[name] for name in names) for c in checkpoints] == [
        (at(15), 10, 22, 0.03, 0.1),
        (at(15, 30), 15, 22, 0.03, 0.1),
        (at(16), 20, 33, 0.12, 0.2),
        (at(16, 30), 30, 33, 0.12, 0.2),
    ]


def test_arriving_an_hour_later_can_change_the_risk(
    api: APIClient, provider: Provider
) -> None:
    # Heavy snow only between 17:00 and 18:00.
    provider.answers[FORECAST] = forecast(
        lambda lat, lon, stamp: {"snowfall": 2.5 if stamp.hour == 18 else 0}
    )
    routes(provider, made_up_route(STRAIGHT, 2))

    early = plan(api).json()["options"][0]["checkpoints"][-1]
    late = plan(api, departure="2027-01-01T10:00").json()["options"][0]["checkpoints"][
        -1
    ]

    assert (early["arrival"], early["level"]) == (at(17), "severe")
    assert (late["arrival"], late["level"]) == (at(18), "low")


def test_explains_the_level_with_the_load_rule(
    api: APIClient, provider: Provider
) -> None:
    provider.answers[FORECAST] = forecast(lambda *_: {"wind_speed_10m": 45})
    routes(provider, made_up_route(STRAIGHT, 2))

    def first(load_lb: int) -> tuple[str, str]:
        checkpoint = plan(api, load_lb=load_lb).json()["options"][0]["checkpoints"][0]
        return checkpoint["level"], checkpoint["reason"]

    assert first(30000) == ("severe", "Wind of 45 mph or more")
    assert first(30001) == (
        "no_travel",
        "Wind of 45 mph or more with a Load over 30,000 lb",
    )


def test_gusts_warn_without_changing_the_level(
    api: APIClient, provider: Provider
) -> None:
    provider.answers[FORECAST] = forecast(
        lambda lat, lon, stamp: {"wind_gusts_10m": 60 if stamp.hour == 16 else 50}
    )
    routes(provider, made_up_route(STRAIGHT, 2))

    checkpoints = plan(api).json()["options"][0]["checkpoints"]

    assert {c["level"] for c in checkpoints} == {"low"}
    assert [c["gust_warning"] for c in checkpoints] == [
        "dangerous",
        "dangerous",
        "strong",
        "strong",
        "strong",
    ]


def test_recommends_the_safest_route_with_the_time_trade_off(
    api: APIClient, provider: Provider
) -> None:
    # Strong wind on the straight road, around miles 50 and 75.
    provider.answers[FORECAST] = forecast(
        lambda lat, lon, stamp: {
            "wind_speed_10m": 36 if lat < 38.3 and -98.2 < lon < -97.5 else 10
        }
    )
    routes(provider, made_up_route(STRAIGHT, 2), made_up_route(NORTHERN, 2.5))

    body = plan(api, load_lb=40000).json()

    straight, northern = body["options"]
    assert straight["risk"]["miles"] == {
        "low": 50,
        "moderate": 0,
        "high": 50,
        "severe": 0,
        "no_travel": 0,
        "unknown": 0,
    }
    assert straight["risk"]["average"] == 1
    assert northern["risk"]["miles"]["low"] == 200
    assert body["recommendation"] == {
        "option_id": 2,
        "safe_to_depart": True,
        "reason": (
            "50.0 fewer High miles than the next-best route; "
            "30 min longer than the fastest"
        ),
    }
    assert straight["no_travel"] == []


def test_says_dont_depart_when_every_route_has_no_travel_miles(
    api: APIClient, provider: Provider
) -> None:
    # A storm across both roads, wider on the northern one.
    provider.answers[FORECAST] = forecast(
        lambda lat, lon, stamp: {
            "wind_speed_10m": 60
            if (-98.8 if lat > 38.3 else -98.3) < lon < -97.8
            else 5
        }
    )
    routes(provider, made_up_route(STRAIGHT, 2), made_up_route(NORTHERN, 2.5))

    response = plan(api)

    assert response.status_code == 200
    body = response.json()
    assert body["recommendation"]["option_id"] == 1
    assert body["recommendation"]["safe_to_depart"] is False
    # Checkpoint 50 alone is in the storm, so its Segment is affected.
    assert body["options"][0]["no_travel"] == [
        {
            "from": {
                "mile": 37.5,
                "time": at(15, 45),
                "time_zone": "America/Chicago",
            },
            "to": {
                "mile": 62.5,
                "time": at(16, 15),
                "time_zone": "America/Chicago",
            },
        }
    ]
    # Neighbouring Checkpoints make one stretch.
    (stretch,) = body["options"][1]["no_travel"]
    assert stretch["to"]["mile"] - stretch["from"]["mile"] == 50


def test_missing_values_are_unknown_and_count_as_severe(
    api: APIClient, provider: Provider
) -> None:
    provider.answers[FORECAST] = forecast(
        lambda lat, lon, stamp: {"rain": None} if lat < 38.3 and lon > -97.8 else {}
    )
    routes(provider, made_up_route(STRAIGHT, 2), made_up_route(NORTHERN, 2.5))

    body = plan(api).json()

    straight = body["options"][0]
    last = straight["checkpoints"][-1]
    assert last["level"] is None
    assert last["reason"] == "Forecast unavailable"
    assert last["rain_in"] is None
    assert last["wind_mph"] == 10
    assert straight["risk"]["miles"]["unknown"] == 37.5
    assert straight["risk"]["miles"]["low"] == 62.5
    assert body["recommendation"]["option_id"] == 2


def test_still_plans_when_part_of_the_forecast_fails(
    api: APIClient, provider: Provider
) -> None:
    working = forecast()

    def failing_in_the_east(request: httpx.Request) -> httpx.Response:
        if any(lon > -84 for _, lon in asked_locations(request)):
            return httpx.Response(502, text="Bad gateway")
        return working(request)

    provider.answers[FORECAST] = failing_in_the_east
    routes(provider, made_up_route([(0, 0), (0, -400), (900, -400)], 20))

    response = plan(api, checkpoint_interval_miles=10)

    assert response.status_code == 200
    miles = response.json()["options"][0]["risk"]["miles"]
    assert miles["low"] > 0
    assert miles["unknown"] > 0


@pytest.mark.parametrize(
    "answer",
    [
        lambda _: httpx.Response(502, text="Bad gateway"),
        lambda _: httpx.Response(
            429, json={"error": True, "reason": "Daily API request limit exceeded."}
        ),
        lambda _: httpx.Response(200, json={"hourly": {}}),
        forecast(lambda *_: dict.fromkeys(CALM)),
    ],
)
def test_total_weather_failure_gives_no_recommendation(
    api: APIClient, provider: Provider, answer: Answer
) -> None:
    provider.answers[FORECAST] = answer
    routes(provider, made_up_route(STRAIGHT, 2))

    response = plan(api)

    assert response.status_code == 503
    error = response.json()["error"]
    assert error["code"] == "service_unavailable"
    assert "forecast" in error["message"]


@pytest.mark.parametrize(
    ("known", "level"), [({"snowfall": 2.5}, "severe"), ({}, None)]
)
def test_still_plans_when_one_kind_of_weather_is_missing_everywhere(
    api: APIClient,
    provider: Provider,
    known: dict[str, float | None],
    level: str | None,
) -> None:
    provider.answers[FORECAST] = forecast(lambda *_: {"wind_speed_10m": None, **known})
    routes(provider, made_up_route(STRAIGHT, 2))

    response = plan(api)

    assert response.status_code == 200
    checkpoints = response.json()["options"][0]["checkpoints"]
    assert {c["level"] for c in checkpoints} == {level}


def test_retries_when_too_many_requests_run_at_once(
    api: APIClient, provider: Provider
) -> None:
    busy = [httpx.Response(429, json={"reason": "Too many concurrent requests"})]
    working = forecast()
    provider.answers[FORECAST] = lambda request: (
        busy.pop() if busy else working(request)
    )
    routes(provider, made_up_route(STRAIGHT, 2))

    assert plan(api).status_code == 200


def test_reads_a_real_forecast(api: APIClient, provider: Provider) -> None:
    (location, *_) = sample("forecast-3-locations")
    provider.answers[FORECAST] = lambda request: httpx.Response(
        200, json=[location for _ in asked_locations(request)]
    )
    routes(provider, made_up_route(STRAIGHT, 2))

    checkpoints = plan(api, checkpoint_interval_miles=50).json()["options"][0][
        "checkpoints"
    ]

    assert [c["wind_mph"] for c in checkpoints] == [8.0, 10.1, 10.7]
    assert [c["gust_mph"] for c in checkpoints] == [21.3, 21.3, 19.5]


def test_asks_for_all_hours_of_the_trip_in_mph_and_inches(
    api: APIClient, provider: Provider
) -> None:
    routes(provider, made_up_route(STRAIGHT, 60.5))

    plan(api, departure="2027-01-01T09:20", rest_stops=False)

    (request,) = forecast_requests(provider)
    assert b"wind_speed_unit=mph" in request.content
    assert b"precipitation_unit=inch" in request.content
    start, end = asked_hours(request)
    assert start <= datetime.fromisoformat("2027-01-01T15:00Z")
    # Arrival is at 03:50, in the hour stamped 04:00.
    assert end >= datetime.fromisoformat("2027-01-04T04:00Z")


def test_long_trips_stay_within_the_forecast_budget(
    api: APIClient, provider: Provider
) -> None:
    provider.answer(ROUTING, sample("route-chicago-denver"))
    plan(api, origin=CHICAGO, destination=DENVER, checkpoint_interval_miles=10)
    routes(
        provider,
        made_up_route([(0, 0), (900, 0), (900, 900), (1800, 900)], 50),
        made_up_route([(0, 0), (0, 800), (1800, 800)], 51),
        made_up_route([(0, 0), (0, -700), (1700, -700), (1700, 0)], 52),
    )

    middle = len(forecast_requests(provider))
    plan(api, origin=SEATTLE, destination=MIAMI, checkpoint_interval_miles=10)

    requests = forecast_requests(provider)
    for trip in (requests[:middle], requests[middle:]):
        places = [place for request in trip for place in asked_locations(request)]
        assert 100 < len(places) <= 300
        assert len(places) == len(set(places))
        assert all(len(asked_locations(request)) <= 100 for request in trip)


def test_forecasts_never_reach_past_the_providers_range(
    api: APIClient, provider: Provider
) -> None:
    routes(provider, made_up_route(STRAIGHT, 24 * 8))

    response = plan(api, departure="2027-01-08T08:00")

    _, end = asked_hours(forecast_requests(provider)[0])
    assert end <= datetime.fromisoformat("2027-01-01T14:00Z") + timedelta(days=14)
    assert response.json()["options"][0]["checkpoints"][-1]["level"] is None
