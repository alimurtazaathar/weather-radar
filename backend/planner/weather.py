"""The weather the truck meets at a given time."""

from collections.abc import Sequence
from datetime import datetime

from providers.weather import HOUR, HourlyForecast
from risk import Conditions

NO_FORECAST = Conditions(wind_mph=None, rain_in=None, snow_in=None)


def conditions_at(forecast: HourlyForecast | None, moment: datetime) -> Conditions:
    if forecast is None:
        return NO_FORECAST
    hour, into_hour = divmod(moment - forecast.start, HOUR)
    return Conditions(
        wind_mph=_between(
            _value(forecast.wind_mph, hour),
            _value(forecast.wind_mph, hour + 1),
            into_hour / HOUR,
        ),
        # The hour being driven through is reported at its end.
        gust_mph=_value(forecast.gust_mph, hour + 1),
        rain_in=_value(forecast.rain_in, hour + 1),
        snow_in=_value(forecast.snow_in, hour + 1),
    )


def start_of_hour(moment: datetime) -> datetime:
    return moment.replace(minute=0, second=0, microsecond=0)


def _between(before: float | None, after: float | None, share: float) -> float | None:
    if before is None or share == 0:
        return before
    return None if after is None else before + (after - before) * share


def _value(values: Sequence[float | None], hour: int) -> float | None:
    return values[hour] if 0 <= hour < len(values) else None
