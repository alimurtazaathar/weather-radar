from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import timedelta
from math import fsum

from risk.rules import RiskLevel

# Missing data must not make a route look safer.
UNKNOWN_COUNTS_AS = RiskLevel.SEVERE


@dataclass(frozen=True, slots=True)
class Segment:
    miles: float
    level: RiskLevel | None
    """`None` is Unknown."""


@dataclass(frozen=True, slots=True)
class RouteRisk:
    miles: Mapping[RiskLevel, float]
    """Miles at every level, zeros included. Unknown miles are separate."""
    unknown_miles: float
    average_risk: float
    travel_time: timedelta
    """Includes Rest Stops."""

    def ranked_miles(self, level: RiskLevel) -> float:
        extra = self.unknown_miles if level is UNKNOWN_COUNTS_AS else 0
        return round(self.miles[level] + extra, 6)


@dataclass(frozen=True, slots=True)
class Recommendation:
    ranking: tuple[int, ...]
    """Positions in the given routes, best first."""
    safe_to_depart: bool
    """False when every route has No Travel miles: `best` is then only the
    least dangerous option."""
    reason: str
    """Why the best route beat the next one, with its time trade-off."""

    @property
    def best(self) -> int:
        return self.ranking[0]


def summarize(segments: Sequence[Segment], travel_time: timedelta) -> RouteRisk:
    miles = {
        level: fsum(s.miles for s in segments if s.level is level)
        for level in RiskLevel
    }
    unknown_miles = fsum(s.miles for s in segments if s.level is None)
    weighted = fsum(level * total for level, total in miles.items())
    total_miles = fsum(miles.values()) + unknown_miles
    return RouteRisk(
        miles=miles,
        unknown_miles=unknown_miles,
        average_risk=(weighted + UNKNOWN_COUNTS_AS * unknown_miles) / total_miles,
        travel_time=travel_time,
    )


def recommend(routes: Sequence[RouteRisk]) -> Recommendation:
    """Rank routes. Equal routes keep the order given."""
    if not routes:
        raise ValueError("At least one route is needed.")
    ranking = sorted(range(len(routes)), key=lambda index: _rank_key(routes[index]))
    return Recommendation(
        ranking=tuple(ranking),
        safe_to_depart=any(
            route.ranked_miles(RiskLevel.NO_TRAVEL) == 0 for route in routes
        ),
        reason=_reason([routes[index] for index in ranking]),
    )


def _rank_key(route: RouteRisk) -> tuple[float, float, float, float, timedelta]:
    return (
        route.ranked_miles(RiskLevel.NO_TRAVEL),
        route.ranked_miles(RiskLevel.SEVERE),
        route.ranked_miles(RiskLevel.HIGH),
        round(route.average_risk, 9),
        route.travel_time,
    )


def _reason(ranked: Sequence[RouteRisk]) -> str:
    if len(ranked) == 1:
        return "The only route found"
    best, runner_up = ranked[0], ranked[1]
    saved = runner_up.travel_time - best.travel_time
    advantage = _safer_because(best, runner_up)
    if advantage is not None:
        comparison = f"{advantage} than the next-best route"
    elif saved:
        comparison = f"Same risk as the next-best route and {_duration(saved)} faster"
    else:
        comparison = "Same risk and travel time as the next-best route"
    extra = best.travel_time - min(route.travel_time for route in ranked)
    trade_off = (
        f"{_duration(extra)} longer than the fastest" if extra else "also the fastest"
    )
    return f"{comparison}; {trade_off}"


def _safer_because(best: RouteRisk, runner_up: RouteRisk) -> str | None:
    """The first risk rule that separates two routes, or `None` if none does."""
    for level, name in (
        (RiskLevel.NO_TRAVEL, "No Travel"),
        (RiskLevel.SEVERE, "Severe"),
        (RiskLevel.HIGH, "High"),
    ):
        fewer = runner_up.ranked_miles(level) - best.ranked_miles(level)
        if fewer > 0:
            if level is UNKNOWN_COUNTS_AS and (
                best.unknown_miles or runner_up.unknown_miles
            ):
                name += " or Unknown"
            amount = f"{fewer:.1f}" if fewer >= 0.05 else "Slightly"
            return f"{amount} fewer {name} miles"
    if _rank_key(best)[:4] != _rank_key(runner_up)[:4]:
        return "Lower Average Risk"
    return None


def _duration(time: timedelta) -> str:
    minutes = round(time.total_seconds() / 60)
    if minutes == 0:
        return "under 1 min"
    hours, minutes = divmod(minutes, 60)
    parts = [f"{hours} h" if hours else "", f"{minutes} min" if minutes else ""]
    return " ".join(part for part in parts if part)
