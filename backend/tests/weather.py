"""Made-up forecasts in the shape Open-Meteo sends them."""

from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from urllib.parse import parse_qs

import httpx

FORECAST = "/v1/forecast"
CALM: dict[str, float | None] = {
    "wind_speed_10m": 10,
    "wind_gusts_10m": 15,
    "rain": 0,
    "showers": 0,
    "snowfall": 0,
}

type Answer = Callable[[httpx.Request], httpx.Response]
type Weather = Callable[[float, float, datetime], dict[str, float | None]]


def forecast(changes: Weather = lambda lat, lon, stamp: {}) -> Answer:
    """Calm weather, except where `changes` names other values for a place and hour."""

    def answer(request: httpx.Request) -> httpx.Response:
        start, end = asked_hours(request)
        hours = (end - start) // timedelta(hours=1) + 1
        stamps = [start + timedelta(hours=n) for n in range(hours)]
        locations = []
        for lat, lon in asked_locations(request):
            values = [{**CALM, **changes(lat, lon, stamp)} for stamp in stamps]
            hourly: dict[str, list[float | None]] = {
                name: [value[name] for value in values] for name in CALM
            }
            hourly["time"] = [int(stamp.timestamp()) for stamp in stamps]
            locations.append({"latitude": lat, "longitude": lon, "hourly": hourly})
        # One location comes as an object, several as a list.
        return httpx.Response(
            200, json=locations if len(locations) > 1 else locations[0]
        )

    return answer


def asked_locations(request: httpx.Request) -> list[tuple[float, float]]:
    form = _form(request)
    return list(
        zip(
            map(float, form["latitude"].split(",")),
            map(float, form["longitude"].split(",")),
            strict=True,
        )
    )


def asked_hours(request: httpx.Request) -> tuple[datetime, datetime]:
    form = _form(request)
    start, end = (
        datetime.fromisoformat(form[name]).replace(tzinfo=UTC)
        for name in ("start_hour", "end_hour")
    )
    return start, end


def _form(request: httpx.Request) -> dict[str, str]:
    return {k: v[0] for k, v in parse_qs(request.content.decode()).items()}
