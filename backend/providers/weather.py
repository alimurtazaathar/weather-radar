"""What the app needs from a weather forecast service."""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Protocol

from providers.geo import Point

HOUR = timedelta(hours=1)


def start_of_hour(moment: datetime) -> datetime:
    return moment.replace(minute=0, second=0, microsecond=0)


@dataclass(frozen=True)
class HourlyForecast:
    """One place's forecast at each whole hour from `start`. `None` means missing.

    Wind is the speed at the hour. Gusts are the strongest, and rain and snow the total,
    of the hour before it.
    """

    start: datetime
    wind_mph: Sequence[float | None]
    gust_mph: Sequence[float | None]
    rain_in: Sequence[float | None]
    snow_in: Sequence[float | None]


class WeatherProvider(Protocol):
    def forecasts(
        self, points: Sequence[Point], start: datetime, end: datetime
    ) -> Mapping[Point, HourlyForecast]:
        """Forecasts for every hour from `start` to `end`, both whole hours.

        Leaves out points whose forecast could not be fetched. Never raises.
        """
        ...
