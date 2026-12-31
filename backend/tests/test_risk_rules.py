import pytest

from risk import (
    Conditions,
    GustWarning,
    Hazard,
    RiskLevel,
    assess,
    hazard_level,
    worst_level,
)

LOW, MODERATE, HIGH, SEVERE, NO_TRAVEL = RiskLevel

LIGHT = 10_000


def calm(
    wind_mph: float | None = 0,
    rain_in: float | None = 0,
    snow_in: float | None = 0,
    gust_mph: float | None = 0,
) -> Conditions:
    return Conditions(
        wind_mph=wind_mph, rain_in=rain_in, snow_in=snow_in, gust_mph=gust_mph
    )


@pytest.mark.parametrize(
    ("wind", "level"),
    [
        (0, LOW),
        (24.99, LOW),
        (25, MODERATE),
        (25.01, MODERATE),
        (34.5, MODERATE),
        (34.99, MODERATE),
        (35, HIGH),
        (35.01, HIGH),
        (44.99, HIGH),
        (45, SEVERE),
        (45.01, SEVERE),
        (54.99, SEVERE),
        (55, NO_TRAVEL),
        (55.01, NO_TRAVEL),
    ],
)
def test_wind_thresholds(wind: float, level: RiskLevel) -> None:
    assert assess(calm(wind_mph=wind), LIGHT).level is level


@pytest.mark.parametrize(
    ("rain", "level"),
    [
        (0, LOW),
        (0.099, LOW),
        (0.10, MODERATE),
        (0.101, MODERATE),
        (0.249, MODERATE),
        (0.25, HIGH),
        (0.251, HIGH),
        (0.499, HIGH),
        (0.50, SEVERE),
        (0.501, SEVERE),
        (0.999, SEVERE),
        (1.00, SEVERE),
        (1.001, NO_TRAVEL),
    ],
)
def test_rain_thresholds(rain: float, level: RiskLevel) -> None:
    assert assess(calm(rain_in=rain), LIGHT).level is level


@pytest.mark.parametrize(
    ("snow", "level"),
    [
        (0, LOW),
        (0.499, LOW),
        (0.5, MODERATE),
        (0.501, MODERATE),
        (0.999, MODERATE),
        (1.0, HIGH),
        (1.001, HIGH),
        (1.999, HIGH),
        (2.0, SEVERE),
        (2.001, SEVERE),
        (2.999, SEVERE),
        (3.0, SEVERE),
        (3.001, NO_TRAVEL),
    ],
)
def test_snow_thresholds(snow: float, level: RiskLevel) -> None:
    assert assess(calm(snow_in=snow), LIGHT).level is level


def test_float_noise_does_not_move_a_value_across_a_cutoff() -> None:
    just_over_one = 1.0000000000000002
    just_under_a_tenth = 0.3 - 0.2
    assert just_over_one > 1.0
    assert just_under_a_tenth < 0.1

    assert assess(calm(rain_in=just_over_one), LIGHT).level is SEVERE
    assert assess(calm(rain_in=just_under_a_tenth), LIGHT).level is MODERATE


@pytest.mark.parametrize(
    ("wind", "load", "level"),
    [
        (34.99, 40_001, MODERATE),
        (35, 40_000, HIGH),
        (35, 40_001, SEVERE),
        (44.99, 40_000, HIGH),
        (44.99, 40_001, SEVERE),
        (44.99, 30_001, HIGH),
        (45, 30_000, SEVERE),
        (45, 30_001, NO_TRAVEL),
        (54.99, 30_000, SEVERE),
        (54.99, 30_001, NO_TRAVEL),
        (45, 40_001, NO_TRAVEL),
        (55, 0, NO_TRAVEL),
        (55, 30_001, NO_TRAVEL),
    ],
)
def test_load_rules(wind: float, load: int, level: RiskLevel) -> None:
    assert assess(calm(wind_mph=wind), load).level is level


def test_load_does_not_change_rain_or_snow() -> None:
    assert assess(calm(rain_in=0.3, snow_in=1.5), 45_000).level is HIGH


@pytest.mark.parametrize(
    ("conditions", "load", "level", "hazard", "reason"),
    [
        (calm(26, 0.6, 1.0), LIGHT, SEVERE, Hazard.RAIN, "Rain of 0.50 in/hr or more"),
        (calm(26, 0.1, 3.1), LIGHT, NO_TRAVEL, Hazard.SNOW, "Snow above 3.0 in/hr"),
        (calm(46, 0.3, 1.0), LIGHT, SEVERE, Hazard.WIND, "Wind of 45 mph or more"),
        (
            calm(46, 0.6, 2.0),
            30_001,
            NO_TRAVEL,
            Hazard.WIND,
            "Wind of 45 mph or more with a Load over 30,000 lb",
        ),
        (
            calm(36),
            40_001,
            SEVERE,
            Hazard.WIND,
            "Wind of 35 mph or more with a Load over 40,000 lb",
        ),
        (calm(56), 45_000, NO_TRAVEL, Hazard.WIND, "Wind of 55 mph or more"),
        (calm(), LIGHT, LOW, None, "Wind, rain and snow are all Low"),
    ],
)
def test_the_worst_hazard_decides_and_is_named(
    conditions: Conditions,
    load: int,
    level: RiskLevel,
    hazard: Hazard | None,
    reason: str,
) -> None:
    assessment = assess(conditions, load)

    assert assessment.level is level
    assert assessment.hazard is hazard
    assert assessment.reason == reason


@pytest.mark.parametrize(
    ("gust", "warning"),
    [
        (None, None),
        (45.99, None),
        (46, GustWarning.STRONG),
        (57.99, GustWarning.STRONG),
        (58, GustWarning.DANGEROUS),
        (90, GustWarning.DANGEROUS),
    ],
)
def test_gusts_warn_without_changing_the_level(
    gust: float | None, warning: GustWarning | None
) -> None:
    assessment = assess(calm(wind_mph=20, gust_mph=gust), 45_000)

    assert assessment.gust_warning is warning
    assert assessment.level is LOW


@pytest.mark.parametrize(
    "conditions",
    [
        calm(None, None, None, None),
        calm(wind_mph=None),
        calm(rain_in=None),
        calm(snow_in=None),
        calm(wind_mph=float("nan")),
        calm(wind_mph=44, rain_in=None),
        calm(rain_in=0.49, snow_in=None),
    ],
)
def test_missing_data_is_unknown(conditions: Conditions) -> None:
    assessment = assess(conditions, LIGHT)

    assert assessment.level is None
    assert assessment.hazard is None
    assert assessment.reason == "Forecast unavailable"


@pytest.mark.parametrize(
    ("conditions", "load", "level", "hazard", "reason"),
    [
        (
            calm(wind_mph=60, snow_in=None),
            LIGHT,
            NO_TRAVEL,
            Hazard.WIND,
            "Wind of 55 mph or more",
        ),
        (
            calm(wind_mph=46, rain_in=None),
            LIGHT,
            SEVERE,
            Hazard.WIND,
            "Wind of 45 mph or more",
        ),
        (
            calm(wind_mph=36, snow_in=None),
            40_001,
            SEVERE,
            Hazard.WIND,
            "Wind of 35 mph or more with a Load over 40,000 lb",
        ),
        (
            calm(wind_mph=None, snow_in=2),
            LIGHT,
            SEVERE,
            Hazard.SNOW,
            "Snow of 2.0 in/hr or more",
        ),
    ],
)
def test_missing_data_does_not_hide_a_known_danger(
    conditions: Conditions, load: int, level: RiskLevel, hazard: Hazard, reason: str
) -> None:
    assessment = assess(conditions, load)

    assert assessment.level is level
    assert assessment.hazard is hazard
    assert assessment.reason == reason


def test_a_single_hazard_can_be_rated_alone() -> None:
    assert hazard_level(Hazard.WIND, 46, 30_001) is NO_TRAVEL
    assert hazard_level(Hazard.RAIN, 0.3, 30_001) is HIGH
    assert hazard_level(Hazard.SNOW, None, 30_001) is None
    assert worst_level([MODERATE, HIGH, LOW]) is HIGH
    assert worst_level([MODERATE, None, LOW]) is None
    assert worst_level([HIGH, None, LOW]) is None
    assert worst_level([None, SEVERE, LOW]) is SEVERE
