"""What the app needs from a truck routing service."""

from bisect import bisect_left, bisect_right
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import NamedTuple, Protocol

from providers.geo import Point


class RoutePosition(NamedTuple):
    point: Point
    driving_s: float


@dataclass(frozen=True)
class Route:
    """A drivable way between two places.

    `distances_m` and `times_s` are running totals at each point.
    Times are the routing service's own estimate of driving time, without Rest Stops.
    """

    points: Sequence[Point]
    distances_m: Sequence[float]
    times_s: Sequence[float]

    @property
    def distance_m(self) -> float:
        return self.distances_m[-1]

    @property
    def driving_s(self) -> float:
        return self.times_s[-1]

    def position_at(self, distance_m: float) -> RoutePosition:
        """Where the truck is, and its driving time so far, after this distance."""
        after = bisect_right(self.distances_m, distance_m)
        after = min(max(after, 1), len(self.points) - 1)
        before = after - 1
        start, end = self.distances_m[before], self.distances_m[after]
        share = (distance_m - start) / (end - start) if end > start else 0.0
        share = min(max(share, 0.0), 1.0)
        a, b = self.points[before], self.points[after]
        return RoutePosition(
            Point(a.lat + (b.lat - a.lat) * share, a.lon + (b.lon - a.lon) * share),
            self.times_s[before] + (self.times_s[after] - self.times_s[before]) * share,
        )

    def distance_after(self, driving_s: float) -> float:
        """How far the truck is after this much driving time."""
        after = bisect_left(self.times_s, driving_s)
        after = min(max(after, 1), len(self.points) - 1)
        before = after - 1
        start, end = self.times_s[before], self.times_s[after]
        share = (driving_s - start) / (end - start) if end > start else 0.0
        from_m, to_m = self.distances_m[before], self.distances_m[after]
        return from_m + (to_m - from_m) * share


class RoutingProvider(Protocol):
    def truck_routes(
        self,
        origin: Point,
        destination: Point,
        *,
        departure: datetime,
        total_weight_lb: int,
        alternatives: int,
    ) -> list[Route]:
        """The best route and up to `alternatives` others, in no set order.

        Raises NoRouteFound or ProviderUnavailable.
        """
        ...

    def truck_route_through(
        self,
        point: Point,
        origin: Point,
        destination: Point,
        *,
        departure: datetime,
        total_weight_lb: int,
    ) -> Route:
        """The best route that passes near the point.

        Raises NoRouteFound or ProviderUnavailable.
        """
        ...
