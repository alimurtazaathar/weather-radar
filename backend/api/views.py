import logging

from django.conf import settings
from django.db import Error, connection
from rest_framework import serializers
from rest_framework.decorators import api_view
from rest_framework.request import Request
from rest_framework.response import Response

from api.errors import NoRoute, ServiceUnavailable
from api.limits import PLACES, TRIPS, check_limits
from api.trips import TripRequest, trip_response
from planner.time_zones import us_time_zone
from planner.trip import ForecastUnavailable, plan_trip
from providers.errors import NoRouteFound, ProviderUnavailable
from providers.http import Deadline
from providers.open_meteo import OpenMeteo
from providers.tomtom import TomTom
from store.forecasts import StoredForecasts

logger = logging.getLogger(__name__)

# Vercel ends a request after 300 seconds (`maxDuration`) without a usable answer. A
# service that stops responding at the last moment can double this at worst.
_TRIP_LIMIT_S = 100
_SEARCH_LIMIT_S = 15


@api_view(["GET"])
def health(request: Request) -> Response:
    return Response(
        {"status": "ok", "database": "up" if _database_reachable() else "down"}
    )


def _database_reachable() -> bool:
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
    except Error as error:
        # The message can name the host and user, so log only the type.
        logger.warning("Database unreachable: %s", type(error).__name__)
        return False
    return True


class PlacesQuery(serializers.Serializer[None]):
    q = serializers.CharField(min_length=3, max_length=200)


@api_view(["GET"])
def places(request: Request) -> Response:
    """Suggests places in the contiguous US for partly typed text."""
    query = PlacesQuery(data=request.query_params)
    query.is_valid(raise_exception=True)
    check_limits(request, PLACES)
    try:
        found = _tomtom(Deadline(_SEARCH_LIMIT_S)).suggest(query.validated_data["q"])
    except ProviderUnavailable:
        raise ServiceUnavailable("Address search is unavailable. Try again.") from None
    return Response(
        {
            "places": [
                {
                    "id": place.id,
                    "name": place.name,
                    "lat": place.point.lat,
                    "lon": place.point.lon,
                    "time_zone": str(zone),
                }
                for place in found
                if (zone := us_time_zone(place.point))
            ]
        },
        # Places rarely change and searches are limited, so browsers and Vercel cache.
        headers={"Cache-Control": "public, max-age=86400, s-maxage=86400"},
    )


@api_view(["POST"])
def trips(request: Request) -> Response:
    trip = TripRequest(data=request.data)
    trip.is_valid(raise_exception=True)
    check_limits(request, TRIPS)
    deadline = Deadline(_TRIP_LIMIT_S)
    try:
        plan = plan_trip(
            trip.validated_data,
            _tomtom(deadline),
            StoredForecasts(OpenMeteo(deadline)),
        )
    except NoRouteFound:
        raise NoRoute from None
    except ProviderUnavailable:
        raise ServiceUnavailable("Truck routing is unavailable. Try again.") from None
    except ForecastUnavailable:
        raise ServiceUnavailable(
            "Weather forecasts are unavailable, so no route can be recommended. "
            "Try again shortly."
        ) from None
    return Response(trip_response(plan))


def _tomtom(deadline: Deadline) -> TomTom:
    return TomTom(settings.TOMTOM_API_KEY, deadline)
