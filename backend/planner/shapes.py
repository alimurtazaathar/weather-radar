"""Route shapes small enough to send to the browser."""

from collections.abc import Sequence
from math import cos, radians

from providers.geo import Point
from providers.routing import Route, RoutePosition

_METERS_PER_DEGREE = 111_195


def simplified_shape(
    route: Route, tolerance_m: float, splits_m: Sequence[float]
) -> tuple[list[RoutePosition], list[int]]:
    """The route's shape with a point added at each split, and those points' indexes.

    Splits are distances from the origin, in order, inside the route.
    """
    line = [
        (route.distances_m[i], RoutePosition(route.points[i], route.times_s[i]))
        for i in simplify(route.points, tolerance_m)
    ]
    shape: list[RoutePosition] = []
    indexes: list[int] = []
    for distance_m, position in line:
        while len(indexes) < len(splits_m) and splits_m[len(indexes)] < distance_m:
            added = route.position_at(splits_m[len(indexes)])
            indexes.append(len(shape))
            shape.append(added)
        shape.append(position)
    return shape, indexes


def simplify(points: Sequence[Point], tolerance_m: float) -> list[int]:
    """Indexes of the points to keep, so the line moves by at most the tolerance.

    Indexes rather than points, so callers can still look up distance and time.
    This is the Douglas-Peucker method.
    """
    # Flat coordinates are accurate enough at this scale and much quicker to compare.
    shrink = cos(radians(points[len(points) // 2].lat))
    xs = [p.lon * shrink * _METERS_PER_DEGREE for p in points]
    ys = [p.lat * _METERS_PER_DEGREE for p in points]
    keep = {0, len(points) - 1}
    stretches = [(0, len(points) - 1)]
    while stretches:
        first, last = stretches.pop()
        x, y = xs[first], ys[first]
        dx, dy = xs[last] - x, ys[last] - y
        squared = dx * dx + dy * dy
        farthest, worst = first, tolerance_m * tolerance_m
        for i in range(first + 1, last):
            px, py = xs[i] - x, ys[i] - y
            if squared:
                along = min(max((px * dx + py * dy) / squared, 0.0), 1.0)
                px -= along * dx
                py -= along * dy
            gap = px * px + py * py
            if gap > worst:
                farthest, worst = i, gap
        if farthest != first:
            keep.add(farthest)
            stretches += [(first, farthest), (farthest, last)]
    return sorted(keep)
