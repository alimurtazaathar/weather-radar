"""The Corridor's weather and the truck's movement in a trip's response."""

from collections.abc import Callable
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
from tests.weather import FORECAST, asked_hours, forecast

pytestmark = pytest.mark.usefixtures("now", "calm_weather")

# Trips leave at 15:00 UTC.
DEPARTURE = datetime.fromisoformat("2027-01-01T15:00Z")
LAYERS = ("risk", "wind", "rain", "snow")


def routes(provider: Provider, *found: dict[str, Any]) -> None:
    provider.answer(ROUTING, {"routes": list(found)})


def corridor(heatmap: dict[str, Any]) -> Callable[[float, float], int | None]:
    """Finds the index of the cell that holds a place."""
    size = heatmap["cell_degrees"]
    indexes = {tuple(cell): index for index, cell in enumerate(heatmap["cells"])}
    return lambda lat, lon: indexes.get((lat // size, lon // size))


def test_cells_cover_the_land_around_every_route(
    api: APIClient, provider: Provider
) -> None:
    provider.answer(ROUTING, sample("route-chicago-denver"))

    body = plan(api, origin=CHICAGO, destination=DENVER).json()

    cell_at = corridor(body["heatmap"])
    # Ten miles is 0.145 degrees north and about 0.19 east at this latitude.
    for option in body["options"]:
        for lon, lat in option["shape"]:
            assert cell_at(lat, lon) is not None
            for north, east in ((0.14, 0), (-0.14, 0), (0, 0.17), (0, -0.17)):
                assert cell_at(lat + north, lon + east) is not None
    # Far from every route there are none.
    assert cell_at(45, -95) is None


def test_every_cell_has_a_level_for_49_hours_in_each_layer(
    api: APIClient, provider: Provider
) -> None:
    # One hazard at a time, each at its own hours after departure.
    def changing(lat: float, lon: float, stamp: datetime) -> dict[str, float | None]:
        hour = (stamp - DEPARTURE) // timedelta(hours=1)
        return {
            "wind_speed_10m": {0: 26, 48: 60}.get(hour, 10),
            # Rain and snow are stamped at the end of the hour they fell in.
            "rain": 0.3 if hour == 11 else 0,
            "snowfall": 2.5 if hour == 49 else 0,
        }

    provider.answers[FORECAST] = forecast(changing)
    routes(provider, made_up_route([(0, 0), (100, 0)], 2))

    heatmap = plan(api, load_lb=0).json()["heatmap"]

    quiet = "0" * 49
    wind = "1" + "0" * 47 + "4"
    rain = "0" * 10 + "2" + "0" * 38
    snow = "0" * 48 + "3"
    risk = "1" + "0" * 9 + "2" + "0" * 37 + "4"
    assert set(heatmap["levels"]) == set(LAYERS)
    for layer, expected in zip(LAYERS, (risk, wind, rain, snow), strict=True):
        assert len(expected) == len(quiet)
        assert set(heatmap["levels"][layer]) == {expected}
        assert len(heatmap["levels"][layer]) == len(heatmap["cells"])


def test_cells_match_the_checkpoints_inside_them(
    api: APIClient, provider: Provider
) -> None:
    provider.answers[FORECAST] = forecast(
        lambda lat, lon, stamp: {"wind_speed_10m": 47 if lon > -98 else 10}
    )
    # Two hours to the end, so its Checkpoint is on a whole hour of the slider.
    routes(provider, made_up_route([(0, 0), (100, 0)], 2))

    body = plan(api, load_lb=35000).json()

    last = body["options"][0]["checkpoints"][-1]
    cell = corridor(body["heatmap"])(last["lat"], last["lon"])
    assert last["level"] == "no_travel"
    assert cell is not None
    assert body["heatmap"]["levels"]["risk"][cell][2] == "4"
    assert body["heatmap"]["levels"]["wind"][cell][2] == "4"
    assert body["heatmap"]["levels"]["rain"][cell][2] == "0"


def test_missing_forecasts_are_marked_and_never_low(
    api: APIClient, provider: Provider
) -> None:
    provider.answers[FORECAST] = forecast(
        lambda lat, lon, stamp: {"snowfall": None} if lon > -98 else {}
    )
    routes(provider, made_up_route([(0, 0), (100, 0)], 2))

    heatmap = plan(api).json()["heatmap"]

    cell = corridor(heatmap)(38, -97.5)
    assert cell is not None
    levels = {layer: heatmap["levels"][layer][cell] for layer in LAYERS}
    assert levels == {
        "risk": "-" * 49,
        "wind": "0" * 49,
        "rain": "0" * 49,
        "snow": "-" * 49,
    }


def test_the_overall_layer_shows_a_known_severe_despite_missing_values(
    api: APIClient, provider: Provider
) -> None:
    provider.answers[FORECAST] = forecast(lambda *_: {"rain": 0.6, "snowfall": None})
    routes(provider, made_up_route([(0, 0), (100, 0)], 2))

    levels = plan(api).json()["heatmap"]["levels"]

    assert set(levels["risk"]) == {"3" * 49}
    assert set(levels["snow"]) == {"-" * 49}


def test_the_legend_gives_each_level_with_load_rules(
    api: APIClient, provider: Provider
) -> None:
    routes(provider, made_up_route([(0, 0), (100, 0)], 2))

    light = plan(api, load_lb=30000).json()["heatmap"]["legend"]
    heavy = plan(api, load_lb=40001).json()["heatmap"]["legend"]

    assert light == {
        "wind": {
            "low": "below 25 mph",
            "moderate": "from 25 mph",
            "high": "from 35 mph",
            "severe": "from 45 mph",
            "no_travel": "from 55 mph",
        },
        "rain": {
            "low": "below 0.10 in/hr",
            "moderate": "from 0.10 in/hr",
            "high": "from 0.25 in/hr",
            "severe": "from 0.50 in/hr",
            "no_travel": "above 1.00 in/hr",
        },
        "snow": {
            "low": "below 0.5 in/hr",
            "moderate": "from 0.5 in/hr",
            "high": "from 1.0 in/hr",
            "severe": "from 2.0 in/hr",
            "no_travel": "above 3.0 in/hr",
        },
    }
    # Every wind from 35 mph is Severe with this Load, so none is High.
    assert heavy["wind"] == {
        "low": "below 25 mph",
        "moderate": "from 25 mph",
        "high": None,
        "severe": "from 35 mph",
        "no_travel": "from 45 mph",
    }


def test_short_trips_still_ask_for_48_hours(api: APIClient, provider: Provider) -> None:
    routes(provider, made_up_route([(0, 0), (100, 0)], 2))

    plan(api, departure="2027-01-01T09:20")

    request = next(r for r in provider.requests if FORECAST in r.url.path)
    start, end = asked_hours(request)
    assert start <= DEPARTURE
    # 48 hours later is 15:20, in the hour stamped 16:00.
    assert end >= datetime.fromisoformat("2027-01-03T16:00Z")


def test_the_truck_is_timed_along_the_drawn_shape(
    api: APIClient, provider: Provider
) -> None:
    # Two hours for the first half and one for the second.
    route = made_up_route([(0, 0), (50, 0), (100, 0)], 3)
    halfway = {
        "pointIndex": 1,
        "distanceInMeters": 50 * 1609.344,
        "travelTimeInSeconds": 7200,
    }
    route["progress"].insert(1, halfway)
    routes(provider, route)

    option = plan(api, checkpoint_interval_miles=50).json()["options"][0]

    # Segments end at miles 25 and 75, and the middle Checkpoint is at mile 50.
    at = dict(zip(option["shape_seconds"], option["shape"], strict=True))
    assert list(at) == sorted(at)
    assert at[0] == [-99, 38]
    assert at[3600][0] == pytest.approx(-99 + 25 / 54.44, abs=0.001)
    assert at[7200][0] == pytest.approx(-99 + 50 / 54.44, abs=0.001)
    assert at[10800] == option["shape"][-1]


def test_a_coast_to_coast_trip_fits_the_hosts_response_limit(
    api: APIClient, provider: Provider
) -> None:
    provider.answers[FORECAST] = forecast(
        lambda lat, lon, stamp: {"wind_speed_10m": (lat * lon * stamp.hour) % 60}
    )

    def winding(north: int) -> list[tuple[float, float]]:
        """A bend every half mile, more than real roads have after simplifying."""
        return [(n / 2, north + n % 2 / 10) for n in range(6000)]

    routes(provider, *(made_up_route(winding(n), 45 + n / 100) for n in (0, 90, 180)))

    response = plan(
        api, origin=SEATTLE, destination=MIAMI, checkpoint_interval_miles=10
    )

    assert response.status_code == 200
    assert len(response.json()["options"]) == 3
    assert len(response.content) < 4_500_000


def test_cells_grow_on_long_trips(api: APIClient, provider: Provider) -> None:
    def cell_degrees(miles: float) -> float:
        routes(provider, made_up_route([(0, 0), (miles, 0)], miles / 60))
        size: float = plan(api).json()["heatmap"]["cell_degrees"]
        return size

    assert cell_degrees(50) < cell_degrees(1200)


def test_partly_failed_forecasts_leave_unknown_cells(
    api: APIClient, provider: Provider
) -> None:
    working = forecast()
    answered: list[httpx.Request] = []

    def only_once(request: httpx.Request) -> httpx.Response:
        answered.append(request)
        return working(request) if len(answered) == 1 else httpx.Response(400)

    provider.answers[FORECAST] = only_once
    routes(provider, made_up_route([(0, 0), (900, 0)], 15))

    body = plan(api).json()

    risk = body["heatmap"]["levels"]["risk"]
    assert set(risk) == {"0" * 49, "-" * 49}


def test_the_truck_stands_still_at_a_rest_stop(
    api: APIClient, provider: Provider
) -> None:
    routes(provider, made_up_route([(0, 0), (500, 0)], 10))

    option = plan(api).json()["options"][0]

    # After 8 hours at 50 mph it rests for 30 minutes.
    timed = list(zip(option["shape_seconds"], option["shape"], strict=True))
    (resting,) = [
        (before, after)
        for before, after in pairwise(timed)
        if before[1] == after[1] and before[0] != after[0]
    ]
    assert [seconds for seconds, _ in resting] == [8 * 3600, 8 * 3600 + 1800]
    assert resting[0][1][0] == pytest.approx(-99 + 400 / 54.44, abs=0.001)
    assert option["shape_seconds"] == sorted(option["shape_seconds"])
    assert option["shape_seconds"][-1] == 10 * 3600 + 1800
    # Segments still cover the shape from end to end.
    ranges = [c["shape_range"] for c in option["checkpoints"]]
    assert ranges[-1][1] == len(option["shape"]) - 1
    assert all(a[1] == b[0] for a, b in pairwise(ranges))
