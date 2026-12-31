"""The JSON a trip is planned from, and the JSON it becomes."""

from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from itertools import accumulate, pairwise
from typing import Any
from zoneinfo import ZoneInfo

from django.utils import timezone
from rest_framework import serializers

from planner.corridor import Heatmap
from planner.shapes import simplified_shape
from planner.time_zones import time_zone_at, us_time_zone
from planner.timeline import RestStop
from planner.trip import CheckpointResult, PlannedOption, Position, Trip, TripPlan
from providers.geo import METERS_PER_MILE, Point, distance_m
from risk import Hazard, RiskLevel, RouteRisk, level_ranges

MAX_TOTAL_WEIGHT_LB = 80_000
DEFAULT_EMPTY_WEIGHT_LB = 35_000
MAX_DAYS_AHEAD = 7
# "Now" is slightly past by the time a filled-in form arrives.
_LATE_BY = timedelta(minutes=10)
_SAME_PLACE_M = 200
_SHAPE_TOLERANCE_M = 40


class PlaceField(serializers.Serializer[Any]):
    lat = serializers.FloatField(min_value=-90, max_value=90)
    lon = serializers.FloatField(min_value=-180, max_value=180)

    def validate(self, attrs: dict[str, float]) -> Point:
        point = Point(attrs["lat"], attrs["lon"])
        if us_time_zone(point) is None:
            raise serializers.ValidationError(
                "Choose a place in the contiguous United States."
            )
        return point


class TripRequest(serializers.Serializer[Any]):
    origin = PlaceField()
    destination = PlaceField()
    # Origin local time, without an offset.
    departure = serializers.DateTimeField(
        input_formats=["%Y-%m-%dT%H:%M", "%Y-%m-%dT%H:%M:%S"], default_timezone=None
    )
    load_lb = serializers.IntegerField(min_value=0)
    empty_weight_lb = serializers.IntegerField(
        min_value=1, default=DEFAULT_EMPTY_WEIGHT_LB
    )
    checkpoint_interval_miles = serializers.ChoiceField(
        choices=[10, 25, 50], default=25
    )
    rest_stops = serializers.BooleanField(default=True)

    def validate(self, attrs: dict[str, Any]) -> Trip:
        errors = {}
        if distance_m(attrs["origin"], attrs["destination"]) < _SAME_PLACE_M:
            errors["destination"] = "Choose a destination away from the origin."
        total = attrs["load_lb"] + attrs["empty_weight_lb"]
        if total > MAX_TOTAL_WEIGHT_LB:
            errors["load_lb"] = (
                f"Total weight is {total:,} lb with the empty truck. "
                f"The limit is {MAX_TOTAL_WEIGHT_LB:,} lb."
            )
        now = timezone.now()
        departure = _to_utc(attrs["departure"], us_time_zone(attrs["origin"]), now)
        if departure < now - _LATE_BY:
            errors["departure"] = (
                "This time has passed at the origin. Choose a later one."
            )
        elif departure > now + timedelta(days=MAX_DAYS_AHEAD):
            errors["departure"] = f"Choose a time within {MAX_DAYS_AHEAD} days."
        if errors:
            raise serializers.ValidationError(errors)
        return Trip(**{**attrs, "departure": max(departure, now)})


def _to_utc(local: datetime, zone: ZoneInfo | None, now: datetime) -> datetime:
    try:
        utc = local.replace(tzinfo=zone).astimezone(UTC)
    except OverflowError:
        # The last hours of the year 9999 are in the year 10000 in UTC.
        return datetime.max.replace(tzinfo=UTC)
    if utc < now - _LATE_BY:
        # When clocks go back an hour repeats. The second one may still be ahead.
        utc = local.replace(tzinfo=zone, fold=1).astimezone(UTC)
    return utc


def trip_response(plan: TripPlan) -> dict[str, Any]:
    trip = plan.trip
    return {
        "departure": _utc(trip.departure),
        "origin": _place(trip.origin),
        "destination": _place(trip.destination),
        "options": [
            {"id": index, **_option(option)}
            for index, option in enumerate(plan.options, start=1)
        ],
        "recommendation": {
            "option_id": plan.recommendation.best + 1,
            "safe_to_depart": plan.recommendation.safe_to_depart,
            "reason": plan.recommendation.reason,
        },
        "heatmap": _heatmap(plan.heatmap, trip.load_lb),
    }


def _option(planned: PlannedOption) -> dict[str, Any]:
    route = planned.option.route
    checkpoints = planned.checkpoints
    checkpoints_m = [c.checkpoint.distance_m for c in checkpoints]
    ends_m = [c.checkpoint.segment_end_m for c in checkpoints[:-1]]
    rests = planned.rest_stops()
    # A Rest Stop is there twice: when the truck stops and when it drives on.
    rests_m = [position.distance_m for position, _ in rests for _ in range(2)]
    breaks_m = sorted([*checkpoints_m[1:-1], *ends_m, *rests_m])
    shape, indexes = simplified_shape(route, _SHAPE_TOLERANCE_M, breaks_m)
    index_at = dict(zip(breaks_m, indexes, strict=True))
    seconds = [planned.timeline.seconds_until(at.driving_s) for at in shape]
    for position, stop in rests:
        # The later of the two, because it replaced the earlier one.
        drives_on = position.time + stop.rule.time_off - planned.timeline.departure
        seconds[index_at[position.distance_m]] = drives_on.total_seconds()
    edges = [0, *(index_at[end] for end in ends_m), len(shape) - 1]
    return {
        "long_detour": planned.option.long_detour,
        "generated": planned.option.generated,
        "distance_miles": _miles(route.distance_m),
        "driving_seconds": round(route.driving_s),
        "rest_seconds": round(planned.timeline.rest_time.total_seconds()),
        "arrival": _utc(planned.timeline.arrival),
        # [lon, lat], as maps expect.
        "shape": [[round(at.point.lon, 5), round(at.point.lat, 5)] for at in shape],
        # When the truck is at each point of the shape, from departure. Rounding near a
        # Rest Stop must not put a point before the one it follows.
        "shape_seconds": [round(at) for at in accumulate(seconds, max)],
        "risk": _risk(planned.risk),
        "rest_stops": [_rest_stop(*rest) for rest in rests],
        "no_travel": [
            {"from": _position(start), "to": _position(end)}
            for start, end in planned.no_travel_stretches()
        ],
        "checkpoints": [
            {**_checkpoint(checkpoint), "shape_range": shape_range}
            for checkpoint, shape_range in zip(
                checkpoints, pairwise(edges), strict=True
            )
        ],
    }


def _heatmap(heatmap: Heatmap, load_lb: int) -> dict[str, Any]:
    cells = heatmap.cells
    return {
        "cell_degrees": heatmap.cell_degrees,
        # A cell's south and west edges are its row and column times its size.
        "cells": [cell.cell for cell in cells],
        # One string per cell with one character per hour, to keep the response small.
        "levels": {
            "risk": [_hours(cell.overall) for cell in cells],
            **{
                hazard.value: [_hours(cell.by_hazard[hazard]) for cell in cells]
                for hazard in Hazard
            },
        },
        "legend": {
            hazard.value: {
                _level(level): text
                for level, text in level_ranges(hazard, load_lb).items()
            }
            for hazard in Hazard
        },
    }


def _hours(levels: Sequence[RiskLevel | None]) -> str:
    """0 for Low to 4 for No Travel, and - for Unknown."""
    return "".join("-" if level is None else str(level.value) for level in levels)


def _risk(risk: RouteRisk) -> dict[str, Any]:
    miles = {_level(level): round(miles, 2) for level, miles in risk.miles.items()}
    return {
        "miles": {**miles, "unknown": round(risk.unknown_miles, 2)},
        "average": round(risk.average_risk, 2),
    }


def _checkpoint(result: CheckpointResult) -> dict[str, Any]:
    conditions, assessment = result.conditions, result.assessment
    at = _position(result.position)
    return {
        "mile": at["mile"],
        "segment_miles": _miles(result.checkpoint.segment_m),
        "lat": round(result.position.point.lat, 5),
        "lon": round(result.position.point.lon, 5),
        "arrival": at["time"],
        "time_zone": at["time_zone"],
        "wind_mph": _amount(conditions.wind_mph),
        "gust_mph": _amount(conditions.gust_mph),
        "rain_in": _amount(conditions.rain_in),
        "snow_in": _amount(conditions.snow_in),
        # None is Unknown.
        "level": None if assessment.level is None else _level(assessment.level),
        "reason": assessment.reason,
        "gust_warning": assessment.gust_warning,
    }


def _rest_stop(position: Position, stop: RestStop) -> dict[str, Any]:
    at = _position(position)
    time_off = stop.rule.time_off
    return {
        "mile": at["mile"],
        "lat": round(position.point.lat, 5),
        "lon": round(position.point.lon, 5),
        "start": at["time"],
        "end": _utc(position.time + time_off),
        "duration_seconds": round(time_off.total_seconds()),
        "time_zone": at["time_zone"],
        "reason": stop.rule.reason,
        "rule": stop.rule.citation,
    }


def _position(position: Position) -> dict[str, Any]:
    return {
        "mile": _miles(position.distance_m),
        "time": _utc(position.time),
        "time_zone": time_zone_at(position.point).key,
    }


def _level(level: RiskLevel) -> str:
    return level.name.lower()


def _miles(meters: float) -> float:
    return round(meters / METERS_PER_MILE, 2)


def _amount(value: float | None) -> float | None:
    return None if value is None else round(value, 3)


def _place(point: Point) -> dict[str, Any]:
    return {"lat": point.lat, "lon": point.lon, "time_zone": str(us_time_zone(point))}


def _utc(moment: datetime) -> str:
    return moment.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
