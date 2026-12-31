"""Open-Meteo weather forecasts."""

import logging
import random
import time
from collections.abc import Mapping, Sequence
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from itertools import batched
from typing import Any

import httpx

from providers.geo import Point
from providers.weather import HourlyForecast

logger = logging.getLogger(__name__)

_URL = "https://api.open-meteo.com/v1/forecast"
_LOCATIONS_PER_REQUEST = 100
# The service refuses more than five requests at once from one address, which other
# apps on the same host may share.
_REQUESTS_AT_ONCE = 3
_TIMEOUT_S = 15
_WAITS_BEFORE_RETRY_S = (0.5, 1.5)


class OpenMeteo:
    def forecasts(
        self, points: Sequence[Point], start: datetime, end: datetime
    ) -> Mapping[Point, HourlyForecast]:
        batches = list(batched(points, _LOCATIONS_PER_REQUEST, strict=False))
        with ThreadPoolExecutor(_REQUESTS_AT_ONCE) as pool:
            answers = pool.map(lambda batch: _fetch(batch, start, end), batches)
            return {
                point: forecast
                for batch, forecasts in zip(batches, answers, strict=True)
                for point, forecast in zip(batch, forecasts, strict=False)
            }


def _fetch(
    points: Sequence[Point], start: datetime, end: datetime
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
    for wait in (*_WAITS_BEFORE_RETRY_S, None):
        try:
            # Sent as a form, because a long list of places doesn't fit in a URL.
            response = httpx.post(_URL, data=form, timeout=_TIMEOUT_S)
        except httpx.HTTPError as error:
            logger.warning("Open-Meteo request failed: %s", type(error).__name__)
        else:
            if response.is_success:
                return _read(response, len(points))
            logger.warning(
                "Open-Meteo answered %s: %s", response.status_code, response.text[:200]
            )
            if not _worth_retrying(response):
                break
        if wait is not None:
            # Uneven waits, so requests refused together don't return together.
            time.sleep(wait * random.uniform(0.5, 1.5))
    return []


def _worth_retrying(response: httpx.Response) -> bool:
    """A used-up quota needs a minute or more, too long to wait here."""
    return response.is_server_error or (
        response.status_code == 429 and "concurrent" in response.text
    )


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
