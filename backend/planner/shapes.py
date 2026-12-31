"""Route shapes small enough to send to the browser."""

from collections.abc import Sequence
from math import cos, radians

from providers.geo import Point

_METERS_PER_DEGREE = 111_195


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
