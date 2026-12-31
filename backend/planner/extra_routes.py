"""Makes more routes by sending the truck through points to either side of the trip."""

import logging
from collections.abc import Callable
from concurrent.futures import Future, ThreadPoolExecutor, wait
from math import cos, radians

from planner.options import doubles_back
from planner.time_zones import us_time_zone
from providers.errors import NoRouteFound, ProviderUnavailable
from providers.geo import Point
from providers.http import Deadline
from providers.routing import Route

logger = logging.getLogger(__name__)

# One request per point, all sent at once, so this stays under the routing service's
# limit of 5 requests a second.
_POSITIONS = (1 / 3, 2 / 3)
_SIDES = (1, -1)
# How far to the side, as a share of the straight line between the trip's ends.
_OFFSET = 0.2
# Coast to coast, a request takes about 5 seconds, or twice that when repeated.
_LONGEST_WAIT_S = 20
# Three tries of 15 seconds and the waits between them.
_FORECASTS_NEED_S = 50


def extra_routes(
    fastest: Route, route_through: Callable[[Point], Route], deadline: Deadline
) -> list[Route]:
    """Whatever arrives in time and doesn't double back.

    Failed requests are left out, never raised. None are made if the forecasts will need
    all the time that is left.
    """
    time_limit_s = min(_LONGEST_WAIT_S, deadline.remaining_s() - _FORECASTS_NEED_S)
    if time_limit_s <= 0:
        return []
    points = [point for point in _offset_points(fastest) if us_time_zone(point)]
    if not points:
        return []
    executor = ThreadPoolExecutor(max_workers=len(points))
    requests = [executor.submit(route_through, point) for point in points]
    done, late = wait(requests, timeout=time_limit_s)
    # Late requests end by themselves. Waiting for them would hold up the trip.
    executor.shutdown(wait=False, cancel_futures=True)
    found = [r.result() for r in requests if r in done and _succeeded(r)]
    routes = [route for route in found if not doubles_back(route)]
    logger.info(
        "Extra routes: %d requested, %d found, %d late, %d usable",
        len(requests),
        len(found),
        len(late),
        len(routes),
    )
    return routes


def _succeeded(request: Future[Route]) -> bool:
    error = request.exception()
    if error and not isinstance(error, NoRouteFound | ProviderUnavailable):
        # The text could hold the routing key, so log only the type.
        logger.error("Extra route failed: %s", type(error).__name__)
    return error is None


def _offset_points(route: Route) -> list[Point]:
    """Points beside the route, at right angles to the line between its ends."""
    start, end = route.points[0], route.points[-1]
    # A degree of longitude is shorter than one of latitude.
    shrink = cos(radians((start.lat + end.lat) / 2))
    north = -(end.lon - start.lon) * shrink * _OFFSET
    east = (end.lat - start.lat) / shrink * _OFFSET
    return [
        Point(round(beside.lat + side * north, 5), round(beside.lon + side * east, 5))
        for beside in (
            route.position_at(share * route.distance_m).point for share in _POSITIONS
        )
        for side in _SIDES
    ]
