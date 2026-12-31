"""Points and distances on the Earth."""

from math import asin, cos, radians, sin, sqrt
from typing import NamedTuple

METERS_PER_MILE = 1609.344
_EARTH_RADIUS_M = 6_371_008.8


class Point(NamedTuple):
    lat: float
    lon: float


def distance_m(a: Point, b: Point) -> float:
    """Great-circle distance."""
    lat_a, lat_b = radians(a.lat), radians(b.lat)
    half_lat = sin((lat_b - lat_a) / 2)
    half_lon = sin(radians(b.lon - a.lon) / 2)
    h = half_lat**2 + cos(lat_a) * cos(lat_b) * half_lon**2
    return 2 * _EARTH_RADIUS_M * asin(sqrt(min(1.0, h)))
