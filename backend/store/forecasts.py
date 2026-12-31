"""Shares forecasts between trips, so they use less of the weather provider's quota."""

from collections.abc import Mapping, Sequence
from datetime import datetime, timedelta

from django.utils import timezone

from providers.geo import Point
from providers.weather import HOUR, HourlyForecast, WeatherProvider
from store.database import attempt
from store.models import StoredForecast

_KEEP_FOR = timedelta(hours=1)
# The provider's forecasts reach 14 days ahead. Rounding up must not pass that.
_ROUND_UP_WITHIN = timedelta(days=13)


class StoredForecasts:
    """Uses forecasts fetched in the last hour and asks `live` only for the rest."""

    def __init__(self, live: WeatherProvider) -> None:
        self._live = live

    def forecasts(
        self, points: Sequence[Point], start: datetime, end: datetime
    ) -> Mapping[Point, HourlyForecast]:
        found = attempt(lambda: _load(points, start, end)) or {}
        missing = [point for point in points if point not in found]
        if missing:
            fetched = self._live.forecasts(missing, *_whole_days(start, end))
            if fetched:
                attempt(lambda: _save(fetched))
            found = {**found, **fetched}
        return {point: _cut(forecast, start, end) for point, forecast in found.items()}


def _whole_days(start: datetime, end: datetime) -> tuple[datetime, datetime]:
    """Rounded out to UTC days, so trips at other times of the day can use them too."""
    day_end = end.replace(hour=23)
    limit = timezone.now().replace(minute=0, second=0, microsecond=0) + _ROUND_UP_WITHIN
    return start.replace(hour=0), max(end, min(day_end, limit))


def _load(
    points: Sequence[Point], start: datetime, end: datetime
) -> dict[Point, HourlyForecast]:
    by_cell = {_cell(point): point for point in points}
    rows = StoredForecast.objects.filter(
        cell__in=list(by_cell),
        start__lte=start,
        end__gte=end,
        expires_at__gt=timezone.now(),
    )
    return {by_cell[row.cell]: HourlyForecast(row.start, **row.hourly) for row in rows}


def _save(forecasts: Mapping[Point, HourlyForecast]) -> None:
    expires_at = timezone.now() + _KEEP_FOR
    rows = [
        StoredForecast(
            cell=_cell(point),
            start=forecast.start,
            end=forecast.start + (len(forecast.wind_mph) - 1) * HOUR,
            hourly={
                "wind_mph": list(forecast.wind_mph),
                "gust_mph": list(forecast.gust_mph),
                "rain_in": list(forecast.rain_in),
                "snow_in": list(forecast.snow_in),
            },
            expires_at=expires_at,
        )
        for point, forecast in forecasts.items()
    ]
    StoredForecast.objects.bulk_create(
        # In a fixed order, so trips saving the same cells at once can't deadlock.
        sorted(rows, key=lambda row: (row.cell, row.start)),
        update_conflicts=True,
        unique_fields=["cell", "start"],
        update_fields=["end", "hourly", "expires_at"],
    )


def _cell(point: Point) -> str:
    return f"{point.lat},{point.lon}"


def _cut(forecast: HourlyForecast, start: datetime, end: datetime) -> HourlyForecast:
    first = max((start - forecast.start) // HOUR, 0)
    hours = slice(first, max((end - forecast.start) // HOUR + 1, 0))
    return HourlyForecast(
        forecast.start + first * HOUR,
        forecast.wind_mph[hours],
        forecast.gust_mph[hours],
        forecast.rain_in[hours],
        forecast.snow_in[hours],
    )
