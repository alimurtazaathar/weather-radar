"""Picks the Route Options to offer from everything the routing service found."""

from collections.abc import Iterable, Iterator, Sequence
from dataclasses import dataclass

from providers.geo import METERS_PER_MILE, Point, distance_m
from providers.routing import Route

WANTED = 3
MAX_SHARED = 0.8
LONG_DETOUR_RATIO = 1.4

# Many routes on a very long trip take too long and can break off.
_LONG_TRIP_M = 1000 * METERS_PER_MILE
_MORE = 5
_MORE_ON_LONG_TRIP = 3

# Two routes share a stretch of road when they pass within about 100 m of each other.
_CELL_DEGREES = 0.001
_CELL_STEP_M = 50
_SAMPLE_STEP_M = 500

# Meeting its own road again this soon is a loop at an interchange or a sharp bend.
_LOOP_M = 2000
_MAX_RETRACED_M = METERS_PER_MILE


@dataclass(frozen=True)
class RouteOption:
    route: Route
    long_detour: bool
    # Made by this app, because the routing service returned too few.
    generated: bool


def routes_to_request(origin: Point, destination: Point) -> int:
    """How many to ask for besides the best one."""
    if distance_m(origin, destination) > _LONG_TRIP_M:
        return _MORE_ON_LONG_TRIP
    return _MORE


def choose_options(
    routes: Sequence[Route], generated: Sequence[Route] = ()
) -> list[RouteOption]:
    """Up to three distinct options, quickest first.

    Long Detours come last, so they only fill places that quicker routes left empty.
    """
    distinct = drop_near_duplicates([*routes, *generated])[:WANTED]
    return [
        RouteOption(
            route,
            long_detour=route.driving_s > LONG_DETOUR_RATIO * distinct[0].driving_s,
            generated=any(route is made for made in generated),
        )
        for route in distinct
    ]


def drop_near_duplicates(routes: Iterable[Route]) -> list[Route]:
    """Quickest first, without routes that mostly follow a quicker one."""
    kept: list[tuple[Route, set[tuple[int, int]]]] = []
    for route in sorted(routes, key=lambda route: route.driving_s):
        if all(_shared(route, cells) <= MAX_SHARED for _, cells in kept):
            kept.append((route, _cells(route)))
    return [route for route, _ in kept]


def doubles_back(route: Route) -> bool:
    """Whether the route returns along a road it already used."""
    first_reached: dict[tuple[int, int], int] = {}
    for index, point in enumerate(_points_every(route, _CELL_STEP_M)):
        first_reached.setdefault(_cell(point), index * _CELL_STEP_M)
    retraced = 0
    for index, point in enumerate(_points_every(route, _SAMPLE_STEP_M)):
        before = index * _SAMPLE_STEP_M - _LOOP_M
        if any(first_reached.get(cell, before) < before for cell in _around(point)):
            retraced += _SAMPLE_STEP_M
    return retraced > _MAX_RETRACED_M


def _shared(route: Route, cells: set[tuple[int, int]]) -> float:
    """The share of the route's length that runs through or next to these cells."""
    samples = _points_every(route, _SAMPLE_STEP_M)
    near = sum(any(cell in cells for cell in _around(point)) for point in samples)
    return near / len(samples)


def _cells(route: Route) -> set[tuple[int, int]]:
    return set(map(_cell, _points_every(route, _CELL_STEP_M)))


def _around(point: Point) -> Iterator[tuple[int, int]]:
    row, col = _cell(point)
    return ((row + r, col + c) for r in (-1, 0, 1) for c in (-1, 0, 1))


def _cell(point: Point) -> tuple[int, int]:
    return round(point.lat / _CELL_DEGREES), round(point.lon / _CELL_DEGREES)


def _points_every(route: Route, step_m: int) -> Sequence[Point]:
    return [
        route.position_at(distance).point
        for distance in range(0, int(route.distance_m) + 1, step_m)
    ]
