"""When the truck reaches each part of a route."""

from dataclasses import dataclass
from datetime import datetime, timedelta


@dataclass(frozen=True)
class RestRule:
    """Time off that is due after an amount of driving."""

    driving_s: int
    time_off: timedelta
    reason: str
    citation: str


# For a solo driver who sets off fully rested.
SHORT_REST = RestRule(
    driving_s=8 * 3600,
    time_off=timedelta(minutes=30),
    reason="30 minutes off after 8 hours of driving",
    citation="49 CFR 395.3(a)(3)(ii)",
)
DAILY_REST = RestRule(
    driving_s=11 * 3600,
    time_off=timedelta(hours=10),
    reason="10 hours off after 11 hours of driving",
    citation="49 CFR 395.3(a)(3)(i)",
)


@dataclass(frozen=True)
class RestStop:
    driving_s: float
    """Driving time from the origin to the Rest Stop."""
    rule: RestRule


@dataclass(frozen=True)
class Timeline:
    """Turns driving time into clock time. The only place that does."""

    departure: datetime
    driving_s: float
    rest_stops: tuple[RestStop, ...] = ()

    def clock_at(self, driving_s: float) -> datetime:
        """When the truck gets there. At a Rest Stop, that is before it rests."""
        # Whole seconds, so rounding can't put a place at a Rest Stop after it.
        rested = (
            stop.rule.time_off
            for stop in self.rest_stops
            if stop.driving_s < round(driving_s)
        )
        return self.departure + timedelta(seconds=driving_s) + sum(rested, timedelta())

    def seconds_until(self, driving_s: float) -> float:
        """Clock time from departure."""
        return (self.clock_at(driving_s) - self.departure).total_seconds()

    @property
    def arrival(self) -> datetime:
        return self.clock_at(self.driving_s)

    @property
    def travel_time(self) -> timedelta:
        return self.arrival - self.departure

    @property
    def rest_time(self) -> timedelta:
        return sum((stop.rule.time_off for stop in self.rest_stops), timedelta())


def required_rest_stops(driving_s: float) -> tuple[RestStop, ...]:
    """None is needed when the trip ends exactly at a limit."""
    stops: list[RestStop] = []
    last_rest = last_daily_rest = 0
    while True:
        short_rest_due = last_rest + SHORT_REST.driving_s
        daily_rest_due = last_daily_rest + DAILY_REST.driving_s
        due = min(short_rest_due, daily_rest_due)
        if due >= driving_s:
            return tuple(stops)
        # 10 hours off also counts as the short rest, so it wins when both are due.
        rule = DAILY_REST if due == daily_rest_due else SHORT_REST
        stops.append(RestStop(due, rule))
        last_rest = due
        if rule is DAILY_REST:
            last_daily_rest = due
