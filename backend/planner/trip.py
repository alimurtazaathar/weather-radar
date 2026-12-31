"""Puts a trip plan together."""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from itertools import groupby

from planner.checkpoints import Checkpoint, place_checkpoints
from planner.corridor import (
    HEATMAP_REACH,
    Heatmap,
    corridor_cells,
    heatmap,
    points_along,
)
from planner.extra_routes import extra_routes
from planner.grid import Cell, Grid, finest_grid
from planner.options import (
    WANTED,
    RouteOption,
    choose_options,
    routes_to_request,
)
from planner.timeline import RestStop, Timeline, required_rest_stops
from planner.weather import conditions_at
from providers.geo import METERS_PER_MILE, Point
from providers.http import Deadline
from providers.routing import RouteRequest, RoutingProvider
from providers.weather import HOUR, HourlyForecast, WeatherProvider, start_of_hour
from risk import (
    Assessment,
    Conditions,
    Recommendation,
    RiskLevel,
    RouteRisk,
    Segment,
    assess,
    recommend,
    summarize,
)

# Forecasts reach 14 days ahead and departures 7. The provider refuses a request that
# goes further, so the end of an extremely slow trip stays Unknown instead.
_FORECAST_REACH = timedelta(days=7)


class ForecastUnavailable(Exception):
    """No Checkpoint of any Route Option has any forecast value."""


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
    def route_request(self) -> RouteRequest:
        return RouteRequest(
            self.origin,
            self.destination,
            self.departure,
            total_weight_lb=self.load_lb + self.empty_weight_lb,
        )


@dataclass(frozen=True)
class Position:
    """A place on a Route Option and when the truck is there."""

    distance_m: float
    point: Point
    time: datetime


@dataclass(frozen=True)
class TimedOption:
    """A Route Option with the time at each Checkpoint, before its weather is known."""

    option: RouteOption
    timeline: Timeline
    checkpoints: list[tuple[Checkpoint, Position]]


@dataclass(frozen=True)
class CorridorWeather:
    grid: Grid
    cells: Sequence[Cell]
    forecasts: Mapping[Point, HourlyForecast]
    """By the center of each cell. Those that could not be fetched are left out."""

    def conditions(self, position: Position) -> Conditions:
        center = self.grid.center(self.grid.cell_at(position.point))
        return conditions_at(self.forecasts.get(center), position.time)


@dataclass(frozen=True)
class CheckpointResult:
    checkpoint: Checkpoint
    position: Position
    conditions: Conditions
    assessment: Assessment


@dataclass(frozen=True)
class PlannedOption:
    option: RouteOption
    timeline: Timeline
    checkpoints: list[CheckpointResult]
    risk: RouteRisk

    def rest_stops(self) -> list[tuple[Position, RestStop]]:
        """Each Rest Stop, with its place and the time it starts."""
        route = self.option.route
        stops = []
        for stop in self.timeline.rest_stops:
            distance_m = route.distance_after(stop.driving_s)
            point = route.position_at(distance_m).point
            start = self.timeline.clock_at(stop.driving_s)
            stops.append((Position(distance_m, point, start), stop))
        return stops

    def no_travel_stretches(self) -> list[tuple[Position, Position]]:
        """Start and end of each unbroken run of No Travel Segments."""
        stretches = []
        for level, group in groupby(self.checkpoints, lambda c: c.assessment.level):
            if level is RiskLevel.NO_TRAVEL:
                run = [result.checkpoint for result in group]
                start, end = run[0].segment_start_m, run[-1].segment_end_m
                stretches.append(
                    (
                        _position(self.option, self.timeline, start),
                        _position(self.option, self.timeline, end),
                    )
                )
        return stretches


@dataclass(frozen=True)
class TripPlan:
    trip: Trip
    options: list[PlannedOption]
    recommendation: Recommendation
    heatmap: Heatmap


def plan_trip(
    trip: Trip,
    routing: RoutingProvider,
    weather: WeatherProvider,
    deadline: Deadline,
) -> TripPlan:
    """Raises NoRouteFound, ProviderUnavailable or ForecastUnavailable."""
    request = trip.route_request
    routes = routing.truck_routes(
        request, alternatives=routes_to_request(trip.origin, trip.destination)
    )
    options = choose_options(routes)
    if len(options) < WANTED:
        extra = extra_routes(
            options[0].route,
            lambda point: routing.truck_route_through(point, request),
            deadline,
        )
        options = choose_options(routes, extra)
    timed = [_timed(trip, option) for option in options]
    corridor = _corridor_weather(trip, timed, weather)
    planned = [_rated(option, corridor, trip.load_lb) for option in timed]
    if not any(
        c.conditions.any_known() for option in planned for c in option.checkpoints
    ):
        raise ForecastUnavailable
    return TripPlan(
        trip,
        planned,
        recommend([option.risk for option in planned]),
        heatmap(
            corridor.grid,
            corridor.cells,
            corridor.forecasts,
            trip.departure,
            trip.load_lb,
        ),
    )


def _timed(trip: Trip, option: RouteOption) -> TimedOption:
    driving_s = option.route.driving_s
    timeline = Timeline(
        trip.departure,
        driving_s,
        required_rest_stops(driving_s) if trip.rest_stops else (),
    )
    checkpoints = place_checkpoints(
        option.route.distance_m, trip.checkpoint_interval_miles
    )
    return TimedOption(
        option,
        timeline,
        [(c, _position(option, timeline, c.distance_m)) for c in checkpoints],
    )


def _corridor_weather(
    trip: Trip, options: Sequence[TimedOption], weather: WeatherProvider
) -> CorridorWeather:
    """Forecasts for the heatmap's hours and until the last arrival."""
    # Checkpoints lie on the routes, so the Corridor's cells hold them all.
    points = [point for timed in options for point in points_along(timed.option.route)]
    grid = finest_grid(lambda grid: corridor_cells(grid, points))
    cells = corridor_cells(grid, points)
    last = min(
        max(
            trip.departure + HEATMAP_REACH,
            *(timed.timeline.arrival for timed in options),
        ),
        trip.departure + _FORECAST_REACH - HOUR,
    )
    forecasts = weather.forecasts(
        [grid.center(cell) for cell in cells],
        start_of_hour(trip.departure),
        start_of_hour(last) + HOUR,
    )
    return CorridorWeather(grid, cells, forecasts)


def _rated(
    timed: TimedOption, corridor: CorridorWeather, load_lb: int
) -> PlannedOption:
    checkpoints = []
    for checkpoint, position in timed.checkpoints:
        conditions = corridor.conditions(position)
        checkpoints.append(
            CheckpointResult(
                checkpoint, position, conditions, assess(conditions, load_lb)
            )
        )
    segments = [
        Segment(c.checkpoint.segment_m / METERS_PER_MILE, c.assessment.level)
        for c in checkpoints
    ]
    risk = summarize(segments, timed.timeline.travel_time)
    return PlannedOption(timed.option, timed.timeline, checkpoints, risk)


def _position(option: RouteOption, timeline: Timeline, distance_m: float) -> Position:
    place = option.route.position_at(distance_m)
    return Position(distance_m, place.point, timeline.clock_at(place.driving_s))
