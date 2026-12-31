"""Open-Meteo weather forecasts."""

import logging
import random
from collections.abc import Mapping, Sequence
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from itertools import batched
from typing import Any

import httpx

from providers.geo import Point
from providers.http import Deadline, fetch
from providers.weather import HourlyForecast

logger = logging.getLogger(__name__)

_URL = "https://api.open-meteo.com/v1/forecast"
_LOCATIONS_PER_REQUEST = 100
# The service refuses more than five requests at once from one address, which other
# apps on the same host may share.
_REQUESTS_AT_ONCE = 3
_TIMEOUT_S = 15
_WAITS_BEFORE_RETRY_S = (0.5, 1.5)
# The quota is shared with other apps on the same address, so it can run out. Waiting
# out the rest of a minute is worth it at most this long.
_LONGEST_WAIT_S = 20


class OpenMeteo:
    def __init__(self, deadline: Deadline) -> None:
        self._deadline = deadline

    def forecasts(
        self, points: Sequence[Point], start: datetime, end: datetime
    ) -> Mapping[Point, HourlyForecast]:
        batches = list(batched(points, _LOCATIONS_PER_REQUEST, strict=False))
        with ThreadPoolExecutor(_REQUESTS_AT_ONCE) as pool:
            answers = pool.map(
                lambda batch: _fetch(batch, start, end, self._deadline), batches
            )
            return {
                point: forecast
                for batch, forecasts in zip(batches, answers, strict=True)
                for point, forecast in zip(batch, forecasts, strict=False)
            }


def _fetch(
    points: Sequence[Point], start: datetime, end: datetime, deadline: Deadline
) -> list[HourlyForecast]:
    """One forecast per point, or none at all if the request fails."""
    form = {
        "latitude": ",".join(str(point.lat) for point in points),
        "longitude": ",".join(str(point.lon) for point in points),
        "hourly": "wind_speed_10m,wind_gusts_10m,rain,showers,snowfall",
        "wind_speed_unit": "mph",
        "precipitation_unit": "inch",
        "timeformat": "unixtime",
        "timezone": "GMT",
        "start_hour": _hour(start),
        "end_hour": _hour(end),
    }
    for wait_s in (*_WAITS_BEFORE_RETRY_S, None):
        asked_wait_s = 0.0
        try:
            # Sent as a form, because a long list of places doesn't fit in a URL.
            response = fetch(
                "POST", _URL, data=form, deadline=deadline, timeout_s=_TIMEOUT_S
            )
        except httpx.HTTPError as error:
            logger.warning("Open-Meteo request failed: %s", type(error).__name__)
        else:
            if response.is_success:
                return _read(response, len(points))
            logger.warning(
                "Open-Meteo answered %s: %s", response.status_code, response.text[:200]
            )
            if not (response.is_server_error or response.status_code == 429):
                break
            asked_wait_s = _asked_to_wait_s(response)
        if wait_s is None or asked_wait_s > _LONGEST_WAIT_S:
            break
        # Uneven waits, so requests refused together don't return together.
        if not deadline.sleep(max(wait_s, asked_wait_s) + random.uniform(0, 1)):
            break
    return []


def _asked_to_wait_s(response: httpx.Response) -> float:
    try:
        return float(response.headers.get("retry-after", 0))
    except ValueError:
        return 0


def _read(response: httpx.Response, wanted: int) -> list[HourlyForecast]:
    try:
        body = response.json()
        # One location comes as an object, several as a list in the order asked.
        locations = body if isinstance(body, list) else [body]
        if len(locations) != wanted:
            raise ValueError("wrong number of locations")
        return [_forecast(location["hourly"]) for location in locations]
    except (ValueError, KeyError, IndexError, TypeError) as error:
        logger.warning("Open-Meteo response has an unexpected shape: %r", error)
        return []


def _forecast(hourly: Mapping[str, Any]) -> HourlyForecast:
    return HourlyForecast(
        start=datetime.fromtimestamp(hourly["time"][0], UTC),
        wind_mph=list(hourly["wind_speed_10m"]),
        gust_mph=list(hourly["wind_gusts_10m"]),
        rain_in=[
            None if rain is None or showers is None else rain + showers
            for rain, showers in zip(hourly["rain"], hourly["showers"], strict=True)
        ],
        snow_in=list(hourly["snowfall"]),
    )


def _hour(moment: datetime) -> str:
    return moment.astimezone(UTC).strftime("%Y-%m-%dT%H:00")
