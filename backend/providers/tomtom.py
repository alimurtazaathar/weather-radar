"""TomTom truck routing and address search."""

import logging
import time
from collections.abc import Iterator, Mapping, Sequence
from contextlib import contextmanager
from datetime import UTC, datetime
from itertools import pairwise
from typing import Any
from urllib.parse import quote

import httpx

from providers.errors import NoRouteFound, ProviderUnavailable
from providers.geo import Point, distance_m
from providers.geocoding import Place
from providers.http import Deadline, fetch
from providers.routing import Route

logger = logging.getLogger(__name__)

_BASE_URL = "https://api.tomtom.com"
_KG_PER_LB = 0.45359237
_ROUTING_TIMEOUT_S = 40
_ROUTE_THROUGH_TIMEOUT_S = 20
_SEARCH_TIMEOUT_S = 8
# A slower failure isn't retried, to leave time for the forecasts.
_RETRY_WITHIN_S = 15
# The service allows a few requests a second and says to wait this long.
_WAIT_WHEN_BUSY_S = 1
# How near a route must pass to a point, as a share of the trip's straight line.
_PASS_WITHIN = 0.03
_NO_ROUTE_CODES = {"NO_ROUTE_FOUND", "MAP_MATCHING_FAILURE"}

type _Params = dict[str, str | int | Sequence[str]]


class TomTom:
    def __init__(self, api_key: str, deadline: Deadline) -> None:
        self._api_key = api_key
        self._deadline = deadline

    def truck_routes(
        self,
        origin: Point,
        destination: Point,
        *,
        departure: datetime,
        total_weight_lb: int,
        alternatives: int,
    ) -> list[Route]:
        return self._truck_routes(
            [_place(origin), _place(destination)],
            departure=departure,
            total_weight_lb=total_weight_lb,
            alternatives=alternatives,
            timeout_s=_ROUTING_TIMEOUT_S,
        )

    def truck_route_through(
        self,
        point: Point,
        origin: Point,
        destination: Point,
        *,
        departure: datetime,
        total_weight_lb: int,
    ) -> Route:
        # A circle lets the truck pass near the point. An exact place would force a stop
        # there, often down a side road and back.
        radius_m = round(distance_m(origin, destination) * _PASS_WITHIN)
        near = f"circle({_place(point)},{radius_m})"
        return self._truck_routes(
            [_place(origin), near, _place(destination)],
            departure=departure,
            total_weight_lb=total_weight_lb,
            alternatives=0,
            timeout_s=_ROUTE_THROUGH_TIMEOUT_S,
        )[0]

    def _truck_routes(
        self,
        places: Sequence[str],
        *,
        departure: datetime,
        total_weight_lb: int,
        alternatives: int,
        timeout_s: float,
    ) -> list[Route]:
        data = self._get(
            f"/routing/1/calculateRoute/{':'.join(places)}/json",
            {
                "travelMode": "truck",
                "vehicleCommercial": "true",
                "vehicleWeight": round(total_weight_lb * _KG_PER_LB),
                "routeType": "fastest",
                "traffic": "true",
                "departAt": departure.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
                "maxAlternatives": alternatives,
                "routeRepresentation": "encodedPolyline",
                "extendedRouteRepresentation": ["distance", "travelTime"],
            },
            timeout_s=timeout_s,
        )
        with _unexpected_shape_is_unavailable():
            return [_route(route) for route in data["routes"]]

    def suggest(self, text: str) -> list[Place]:
        data = self._get(
            f"/search/2/search/{quote(text, safe='')}.json",
            {
                "typeahead": "true",
                "limit": 6,
                "language": "en-US",
                "countrySet": "US",
                "idxSet": "Geo,PAD,Addr,Str",
                # The box around the contiguous US.
                "topLeft": "49.5,-125.0",
                "btmRight": "24.4,-66.9",
            },
            timeout_s=_SEARCH_TIMEOUT_S,
        )
        with _unexpected_shape_is_unavailable():
            return [
                Place(
                    id=result["id"],
                    name=result["address"]["freeformAddress"],
                    point=Point(result["position"]["lat"], result["position"]["lon"]),
                )
                for result in data["results"]
            ]

    def _get(self, path: str, params: _Params, *, timeout_s: float) -> dict[str, Any]:
        # Never log the URL or the exception text: both can hold the key.
        params = {**params, "key": self._api_key}
        started = time.monotonic()

        def send() -> httpx.Response:
            return fetch(
                "GET",
                _BASE_URL + path,
                params=params,
                deadline=self._deadline,
                timeout_s=timeout_s,
            )

        def may_retry() -> bool:
            return time.monotonic() - started <= _RETRY_WITHIN_S

        try:
            try:
                response = send()
            except httpx.RemoteProtocolError:
                # Long routes sometimes break off mid-response.
                if not may_retry():
                    raise
                response = send()
            else:
                busy = response.status_code == 429 or response.is_server_error
                if busy and may_retry() and self._deadline.sleep(_WAIT_WHEN_BUSY_S):
                    response = send()
            body = response.json()
        except (httpx.HTTPError, ValueError) as error:
            logger.warning("TomTom request failed: %s", type(error).__name__)
            raise ProviderUnavailable from None
        if response.is_success and isinstance(body, dict):
            return body
        code = _error_code(body)
        if code in _NO_ROUTE_CODES:
            raise NoRouteFound
        logger.warning("TomTom answered %s %s", response.status_code, code)
        raise ProviderUnavailable


@contextmanager
def _unexpected_shape_is_unavailable() -> Iterator[None]:
    try:
        yield
    except (KeyError, IndexError, TypeError) as error:
        logger.warning("TomTom response has an unexpected shape: %r", error)
        raise ProviderUnavailable from None


def _place(point: Point) -> str:
    return f"{point.lat},{point.lon}"


def _error_code(body: object) -> str:
    detail = body.get("detailedError") if isinstance(body, Mapping) else None
    return str(detail.get("code")) if isinstance(detail, Mapping) else "unknown"


def _route(data: Mapping[str, Any]) -> Route:
    points = [
        point
        for leg in data["legs"]
        for point in _decode(leg["encodedPolyline"], leg["encodedPolylinePrecision"])
    ]
    distances: list[float] = [0.0]
    times: list[float] = [0.0]
    # TomTom reports progress only at some points. Between them, share out its distance
    # and time in proportion to the length of each stretch of road.
    for start, end in pairwise(data["progress"]):
        first, last = start["pointIndex"], end["pointIndex"]
        lengths = [distance_m(a, b) for a, b in pairwise(points[first : last + 1])]
        total = sum(lengths)
        covered = 0.0
        for length in lengths:
            covered += length
            share = covered / total if total else 1.0
            distances.append(_between(start, end, "distanceInMeters", share))
            times.append(_between(start, end, "travelTimeInSeconds", share))
    if len(points) < 2 or len(points) != len(distances):
        raise IndexError("progress does not match the route's points")
    return Route(points, distances, times)


def _between(
    start: Mapping[str, Any], end: Mapping[str, Any], key: str, share: float
) -> float:
    return float(start[key] + (end[key] - start[key]) * share)


def _decode(polyline: str, precision: int) -> list[Point]:
    """Google's encoded polyline format."""
    scale = 10**precision
    totals = [0, 0]
    points = []
    axis = value = shift = 0
    for character in polyline:
        chunk = ord(character) - 63
        value |= (chunk & 0x1F) << shift
        shift += 5
        if chunk >= 0x20:
            continue
        totals[axis] += ~(value >> 1) if value & 1 else value >> 1
        value = shift = 0
        if axis:
            points.append(Point(totals[0] / scale, totals[1] / scale))
        axis ^= 1
    return points
