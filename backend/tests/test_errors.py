import pytest
from django.urls import include, path
from rest_framework import serializers
from rest_framework.decorators import api_view
from rest_framework.exceptions import Throttled
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.test import APIClient

from api.errors import ServiceUnavailable


class PlaceSerializer(serializers.Serializer[None]):
    lat = serializers.FloatField(max_value=90)


class TripSerializer(serializers.Serializer[None]):
    load = serializers.IntegerField(min_value=0)
    origin = PlaceSerializer()


@api_view(["POST"])
def validate(request: Request) -> Response:
    TripSerializer(data=request.data).is_valid(raise_exception=True)
    return Response({})


@api_view(["GET"])
def throttled(request: Request) -> Response:
    raise Throttled(wait=30)


@api_view(["GET"])
def unavailable(request: Request) -> Response:
    raise ServiceUnavailable("Routing is unavailable.")


@api_view(["GET"])
def broken(request: Request) -> Response:
    raise RuntimeError("private detail")


urlpatterns = [
    path("", include("config.urls")),
    path("validate", validate),
    path("throttled", throttled),
    path("unavailable", unavailable),
    path("broken", broken),
]
handler404 = "api.errors.not_found"
handler500 = "api.errors.server_error"

pytestmark = pytest.mark.urls(__name__)


def test_invalid_input_explains_each_field(api: APIClient) -> None:
    response = api.post("/validate", {"load": -1, "origin": {"lat": 91}}, format="json")

    assert response.status_code == 400
    assert response.json() == {
        "error": {
            "code": "invalid_input",
            "message": "Some fields need correcting.",
            "fields": {
                "load": ["Ensure this value is greater than or equal to 0."],
                "origin.lat": ["Ensure this value is less than or equal to 90."],
            },
        }
    }


def test_malformed_json_is_invalid_input(api: APIClient) -> None:
    response = api.post("/validate", "{", content_type="application/json")

    assert response.status_code == 400
    assert response.json()["error"]["code"] == "invalid_input"


@pytest.mark.parametrize(
    ("url", "status", "code", "message"),
    [
        (
            "/throttled",
            429,
            "rate_limited",
            "Too many requests. Try again in 30 seconds.",
        ),
        ("/unavailable", 503, "service_unavailable", "Routing is unavailable."),
        ("/broken", 500, "internal_error", "Something went wrong. Try again."),
        ("/api/v1/nothing-here", 404, "not_found", "Not found."),
        ("/validate", 405, "method_not_allowed", 'Method "GET" not allowed.'),
    ],
)
def test_every_failure_uses_the_shared_shape(
    api: APIClient, url: str, status: int, code: str, message: str
) -> None:
    response = api.get(url)

    assert response.status_code == status
    assert response.json() == {
        "error": {"code": code, "message": message, "fields": {}}
    }


def test_rate_limit_says_when_to_retry(api: APIClient) -> None:
    assert api.get("/throttled")["Retry-After"] == "30"
