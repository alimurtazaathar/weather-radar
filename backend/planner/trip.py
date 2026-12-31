"""Puts a trip plan together."""

from dataclasses import dataclass
from datetime import datetime, timedelta

from planner.extra_routes import extra_routes
from planner.options import (
    WANTED,
    RouteOption,
    alternatives_to_request,
    choose_options,
)
from providers.geo import Point
from providers.routing import RoutingProvider


@dataclass(frozen=True)
class Trip:
    origin: Point
    destination: Point
    departure: datetime
    load_lb: int
    empty_weight_lb: int
    checkpoint_interval_miles: int
    rest_stops: bool

    @property
    def total_weight_lb(self) -> int:
        return self.load_lb + self.empty_weight_lb


@dataclass(frozen=True)
class PlannedOption:
    option: RouteOption
    arrival: datetime


@dataclass(frozen=True)
class TripPlan:
    trip: Trip
    options: list[PlannedOption]


def plan_trip(trip: Trip, routing: RoutingProvider) -> TripPlan:
    """Raises NoRouteFound or ProviderUnavailable."""
    routes = routing.truck_routes(
        trip.origin,
        trip.destination,
        departure=trip.departure,
        total_weight_lb=trip.total_weight_lb,
        alternatives=alternatives_to_request(trip.origin, trip.destination),
    )
    options = choose_options(routes)
    if len(options) < WANTED:
        extra = extra_routes(
            options[0].route,
            lambda point: routing.truck_route_through(
                point,
                trip.origin,
                trip.destination,
                departure=trip.departure,
                total_weight_lb=trip.total_weight_lb,
            ),
        )
        options = choose_options(routes, extra)
    return TripPlan(
        trip,
        [
            PlannedOption(
                option, trip.departure + timedelta(seconds=option.route.driving_s)
            )
            for option in options
        ],
    )
