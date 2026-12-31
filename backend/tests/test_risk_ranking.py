from datetime import timedelta

import pytest

from risk import RiskLevel, RouteRisk, Segment, recommend, summarize

LOW, MODERATE, HIGH, SEVERE, NO_TRAVEL = RiskLevel


def route(*segments: tuple[float, RiskLevel | None], minutes: int = 600) -> RouteRisk:
    return summarize(
        [Segment(miles, level) for miles, level in segments],
        timedelta(minutes=minutes),
    )


def test_summary_adds_miles_per_level_and_weights_average_risk_by_miles() -> None:
    summary = route((10, LOW), (30, HIGH), (50, LOW), (10, NO_TRAVEL))

    assert summary.miles == {
        LOW: 60,
        MODERATE: 0,
        HIGH: 30,
        SEVERE: 0,
        NO_TRAVEL: 10,
    }
    assert summary.unknown_miles == 0
    assert summary.average_risk == pytest.approx(1.0)


def test_unknown_miles_are_reported_as_unknown_but_averaged_as_severe() -> None:
    summary = route((50, LOW), (50, None))

    assert summary.unknown_miles == 50
    assert summary.miles[SEVERE] == 0
    assert summary.average_risk == pytest.approx(1.5)


# In each case the second route wins on the rule named, and loses on every later one.
@pytest.mark.parametrize(
    ("loser", "winner", "reason"),
    [
        (
            route((95, LOW), (5, NO_TRAVEL), minutes=500),
            route((100, SEVERE), minutes=600),
            "5.0 fewer No Travel miles than the next-best route; "
            "1 h 40 min longer than the fastest",
        ),
        (
            route((90, LOW), (10, SEVERE), minutes=590),
            route((100, HIGH), minutes=600),
            "10.0 fewer Severe miles than the next-best route; "
            "10 min longer than the fastest",
        ),
        (
            route((90, LOW), (10, HIGH), minutes=480),
            route((100, MODERATE), minutes=600),
            "10.0 fewer High miles than the next-best route; "
            "2 h longer than the fastest",
        ),
        (
            route((50, LOW), (50, MODERATE), minutes=599),
            route((60, LOW), (40, MODERATE), minutes=600),
            "Lower Average Risk than the next-best route; "
            "1 min longer than the fastest",
        ),
        (
            route((100, LOW), minutes=600),
            route((100, LOW), minutes=575),
            "Same risk as the next-best route and 25 min faster; also the fastest",
        ),
    ],
)
def test_each_rule_decides_only_when_earlier_rules_tie(
    loser: RouteRisk, winner: RouteRisk, reason: str
) -> None:
    result = recommend([loser, winner])

    assert result.ranking == (1, 0)
    assert result.reason == reason
    assert recommend([winner, loser]).ranking == (0, 1)


def test_a_recommended_route_that_is_also_fastest_says_so() -> None:
    result = recommend([route((100, LOW), minutes=500), route((100, HIGH))])

    assert result.reason == (
        "100.0 fewer High miles than the next-best route; also the fastest"
    )


def test_a_complete_tie_keeps_the_given_order() -> None:
    result = recommend([route((100, LOW)), route((100, LOW)), route((100, LOW))])

    assert result.ranking == (0, 1, 2)
    assert result.reason == (
        "Same risk and travel time as the next-best route; also the fastest"
    )


def test_float_noise_in_miles_does_not_break_a_tie() -> None:
    noisy = route((0.1, SEVERE), (0.2, SEVERE), (99.7, LOW), minutes=600)
    exact = route((0.3, SEVERE), (99.7, LOW), minutes=601)

    assert recommend([exact, noisy]).ranking == (1, 0)


def test_time_trade_off_compares_with_the_fastest_of_all_routes() -> None:
    result = recommend(
        [
            route((100, SEVERE), minutes=500),
            route((100, LOW), minutes=600),
            route((100, HIGH), minutes=550),
        ]
    )

    assert result.ranking == (1, 2, 0)
    assert result.reason.endswith("1 h 40 min longer than the fastest")


def test_a_faster_but_riskier_route_is_mentioned_when_the_best_two_tie() -> None:
    result = recommend(
        [
            route((100, HIGH), minutes=500),
            route((100, LOW), minutes=600),
            route((100, LOW), minutes=610),
        ]
    )

    assert result.reason == (
        "Same risk as the next-best route and 10 min faster; "
        "1 h 40 min longer than the fastest"
    )


def test_unknown_miles_rank_as_severe() -> None:
    unknown = route((80, LOW), (20, None), minutes=500)
    severe = route((90, LOW), (10, SEVERE), minutes=600)

    result = recommend([unknown, severe])

    assert result.ranking == (1, 0)
    assert result.reason.startswith("10.0 fewer Severe or Unknown miles")


def test_do_not_depart_when_every_route_has_no_travel_miles() -> None:
    result = recommend(
        [
            route((80, LOW), (20, NO_TRAVEL), minutes=500),
            route((95, LOW), (5, NO_TRAVEL), minutes=600),
        ]
    )

    assert result.safe_to_depart is False
    assert result.best == 1


def test_one_route_without_no_travel_miles_is_enough_to_depart() -> None:
    result = recommend(
        [route((100, NO_TRAVEL), minutes=500), route((100, SEVERE), minutes=600)]
    )

    assert result.safe_to_depart is True
    assert result.best == 1


def test_a_single_route_is_recommended_as_the_only_one() -> None:
    result = recommend([route((100, LOW))])

    assert result.best == 0
    assert result.reason == "The only route found"


def test_nothing_to_rank_is_an_error() -> None:
    with pytest.raises(ValueError, match="route"):
        recommend([])
