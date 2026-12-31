"""The JSON a trip is planned from, and the JSON it becomes."""

from datetime import UTC, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from django.utils import timezone
from rest_framework import serializers

from planner.shapes import simplify
from planner.time_zones import us_time_zone
from planner.trip import PlannedOption, Trip, TripPlan
from providers.geo import METERS_PER_MILE, Point, distance_m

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
    utc = local.replace(tzinfo=zone).astimezone(UTC)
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
    }


def _option(planned: PlannedOption) -> dict[str, Any]:
    route = planned.option.route
    return {
        "long_detour": planned.option.long_detour,
        "generated": planned.option.generated,
        "distance_miles": round(route.distance_m / METERS_PER_MILE, 2),
        "driving_seconds": round(route.driving_s),
        "arrival": _utc(planned.arrival),
        # [lon, lat], as maps expect.
        "shape": [
            [round(route.points[i].lon, 5), round(route.points[i].lat, 5)]
            for i in simplify(route.points, _SHAPE_TOLERANCE_M)
        ],
    }


def _place(point: Point) -> dict[str, Any]:
    return {"lat": point.lat, "lon": point.lon, "time_zone": str(us_time_zone(point))}


def _utc(moment: datetime) -> str:
    return moment.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
