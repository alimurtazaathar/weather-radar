import math
from collections.abc import Iterable
from dataclasses import dataclass
from enum import IntEnum, StrEnum


class RiskLevel(IntEnum):
    """Values are the weights used for Average Risk.

    Unknown is not a Risk Level: it is `None` wherever a level is optional.
    Low is 0, so test for Unknown with `is None`, not truthiness.
    """

    LOW = 0
    MODERATE = 1
    HIGH = 2
    SEVERE = 3
    NO_TRAVEL = 4


class Hazard(StrEnum):
    WIND = "wind"
    RAIN = "rain"
    SNOW = "snow"


class GustWarning(StrEnum):
    STRONG = "strong"
    DANGEROUS = "dangerous"


@dataclass(frozen=True, slots=True)
class Thresholds:
    """Values from which each level applies."""

    moderate: float
    high: float
    severe: float
    no_travel: float
    no_travel_at_cutoff: bool
    template: str

    def level(self, value: float) -> RiskLevel:
        if value > self.no_travel or (
            self.no_travel_at_cutoff and value == self.no_travel
        ):
            return RiskLevel.NO_TRAVEL
        if value >= self.severe:
            return RiskLevel.SEVERE
        if value >= self.high:
            return RiskLevel.HIGH
        if value >= self.moderate:
            return RiskLevel.MODERATE
        return RiskLevel.LOW

    def describe(self, level: RiskLevel) -> str:
        """The condition for a level above Low, such as "Wind of 45 mph or more"."""
        cutoff = {
            RiskLevel.MODERATE: self.moderate,
            RiskLevel.HIGH: self.high,
            RiskLevel.SEVERE: self.severe,
            RiskLevel.NO_TRAVEL: self.no_travel,
        }[level]
        amount = self.template.format(cutoff)
        if level is RiskLevel.NO_TRAVEL and not self.no_travel_at_cutoff:
            return f"above {amount}"
        return f"of {amount} or more"


@dataclass(frozen=True, slots=True)
class LoadRule:
    """Raises the wind level when the Load is over a limit."""

    from_mph: float
    over_lb: int
    level: RiskLevel


THRESHOLDS = {
    Hazard.WIND: Thresholds(25, 35, 45, 55, True, "{:.0f} mph"),
    Hazard.RAIN: Thresholds(0.10, 0.25, 0.50, 1.00, False, "{:.2f} in/hr"),
    Hazard.SNOW: Thresholds(0.5, 1.0, 2.0, 3.0, False, "{:.1f} in/hr"),
}
LOAD_RULES = (
    LoadRule(from_mph=45, over_lb=30_000, level=RiskLevel.NO_TRAVEL),
    LoadRule(from_mph=35, over_lb=40_000, level=RiskLevel.SEVERE),
)
GUST_WARNINGS_FROM_MPH = (
    (58, GustWarning.DANGEROUS),
    (46, GustWarning.STRONG),
)


@dataclass(frozen=True, slots=True)
class Conditions:
    """Forecast at one place and time. `None` means the forecast is missing."""

    wind_mph: float | None
    rain_in: float | None
    snow_in: float | None
    gust_mph: float | None = None

    def any_known(self) -> bool:
        values = (self.wind_mph, self.rain_in, self.snow_in, self.gust_mph)
        return any(_exact(value) is not None for value in values)


@dataclass(frozen=True, slots=True)
class Assessment:
    level: RiskLevel | None
    """`None` is Unknown."""
    hazard: Hazard | None
    """The deciding hazard; `None` when Low or Unknown."""
    reason: str
    gust_warning: GustWarning | None


def assess(conditions: Conditions, load_lb: float) -> Assessment:
    """Rate a Checkpoint and explain what decided it. Ties name wind, then rain."""
    levels = hazard_levels(conditions, load_lb)
    level = worst_level(levels.values())
    hazard = None
    if level is None:
        reason = "Forecast unavailable"
    elif level is RiskLevel.LOW:
        reason = "Wind, rain and snow are all Low"
    else:
        hazard = next(name for name, rated in levels.items() if rated is level)
        reason = _reason(hazard, level, conditions.wind_mph, load_lb)
    return Assessment(level, hazard, reason, gust_warning(conditions.gust_mph))


def hazard_levels(
    conditions: Conditions, load_lb: float
) -> dict[Hazard, RiskLevel | None]:
    """Rate every hazard on its own, load rules included. `None` is Unknown."""
    amounts = {
        Hazard.WIND: conditions.wind_mph,
        Hazard.RAIN: conditions.rain_in,
        Hazard.SNOW: conditions.snow_in,
    }
    return {
        hazard: hazard_level(hazard, amount, load_lb)
        for hazard, amount in amounts.items()
    }


def hazard_level(
    hazard: Hazard, value: float | None, load_lb: float
) -> RiskLevel | None:
    """Rate one hazard, load rules included. `None` is Unknown."""
    amount = _exact(value)
    if amount is None:
        return None
    level = THRESHOLDS[hazard].level(amount)
    if hazard is Hazard.WIND:
        rule = _load_rule(amount, load_lb)
        if rule is not None and rule.level > level:
            return rule.level
    return level


def level_ranges(hazard: Hazard, load_lb: float) -> dict[RiskLevel, str | None]:
    """The values that get each level with this Load, such as "from 25 mph".

    `None` for a level that the load rules replace with a higher one.
    """
    thresholds = THRESHOLDS[hazard]
    ranges: dict[RiskLevel, str | None] = {
        RiskLevel.LOW: "below " + thresholds.template.format(thresholds.moderate),
        **dict.fromkeys(list(RiskLevel)[1:]),
    }
    # From the top down, so the lowest value that gets a level is the one that stays.
    for value in (
        thresholds.no_travel,
        thresholds.severe,
        thresholds.high,
        thresholds.moderate,
    ):
        above = value == thresholds.no_travel and not thresholds.no_travel_at_cutoff
        level = RiskLevel.NO_TRAVEL if above else hazard_level(hazard, value, load_lb)
        if level is not None:
            word = "above" if above else "from"
            ranges[level] = f"{word} {thresholds.template.format(value)}"
    return ranges


def worst_level(levels: Iterable[RiskLevel | None]) -> RiskLevel | None:
    """Unknown if any level is, unless another is already Severe or No Travel."""
    worst = RiskLevel.LOW
    unknown = False
    for level in levels:
        if level is None:
            unknown = True
        elif level > worst:
            worst = level
    return None if unknown and worst < RiskLevel.SEVERE else worst


def gust_warning(gust_mph: float | None) -> GustWarning | None:
    gust = _exact(gust_mph)
    if gust is None:
        return None
    return next(
        (name for cutoff, name in GUST_WARNINGS_FROM_MPH if gust >= cutoff), None
    )


def _exact(value: float | None) -> float | None:
    """Drop float noise, so rain summed as 0.7 + 0.2 + 0.1 is exactly 1.00."""
    if value is None or math.isnan(value):
        return None
    return round(value, 9)


def _load_rule(wind_mph: float, load_lb: float) -> LoadRule | None:
    for rule in LOAD_RULES:
        if wind_mph >= rule.from_mph and load_lb > rule.over_lb:
            return rule
    return None


def _reason(
    hazard: Hazard, level: RiskLevel, wind_mph: float | None, load_lb: float
) -> str:
    thresholds = THRESHOLDS[hazard]
    name = hazard.capitalize()
    wind = _exact(wind_mph)
    if hazard is Hazard.WIND and wind is not None and thresholds.level(wind) < level:
        rule = _load_rule(wind, load_lb)
        if rule is not None:
            speed = thresholds.template.format(rule.from_mph)
            return f"{name} of {speed} or more with a Load over {rule.over_lb:,} lb"
    return f"{name} {thresholds.describe(level)}"
