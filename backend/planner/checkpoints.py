"""Where a route's weather is checked."""

from dataclasses import dataclass
from itertools import pairwise

from providers.geo import METERS_PER_MILE

# A route this close to a whole number of intervals ends on its last one.
_SAME_PLACE_M = 10


@dataclass(frozen=True)
class Checkpoint:
    """A place along a route and the Segment it stands for, in meters from origin."""

    distance_m: float
    segment_start_m: float
    segment_end_m: float

    @property
    def segment_m(self) -> float:
        return self.segment_end_m - self.segment_start_m


def place_checkpoints(route_m: float, interval_miles: int) -> list[Checkpoint]:
    """At every interval, plus the origin and destination."""
    interval_m = interval_miles * METERS_PER_MILE
    distances = [0.0]
    while distances[-1] + interval_m < route_m - _SAME_PLACE_M:
        distances.append(len(distances) * interval_m)
    distances.append(route_m)
    halfway = [(a + b) / 2 for a, b in pairwise(distances)]
    return [
        Checkpoint(distance, start, end)
        for distance, start, end in zip(
            distances, [0.0, *halfway], [*halfway, route_m], strict=True
        )
    ]
