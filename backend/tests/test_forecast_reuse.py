"""Forecasts are kept for an hour and shared between trips."""

import httpx
import pytest
from rest_framework.test import APIClient

from store.models import RequestCount, StoredForecast
from tests.conftest import Clock, Provider
from tests.test_trip_weather import NORTHERN, STRAIGHT, forecast_requests, routes
from tests.test_trips import made_up_route, plan
from tests.weather import FORECAST, asked_locations, forecast

pytestmark = pytest.mark.usefixtures("calm_weather")


@pytest.fixture(autouse=True)
def one_route(clock: Clock, provider: Provider) -> None:
    routes(provider, made_up_route(STRAIGHT, 2))


def test_the_same_trip_reuses_its_forecasts(api: APIClient, provider: Provider) -> None:
    first = plan(api)
    asked = len(forecast_requests(provider))

    second = plan(api)

    assert second.status_code == 200
    assert second.json() == first.json()
    assert asked == len(forecast_requests(provider)) == 1


def test_a_later_departure_the_same_day_reuses_forecasts(
    api: APIClient, provider: Provider
) -> None:
    provider.answers[FORECAST] = forecast(
        lambda lat, lon, stamp: {"wind_speed_10m": stamp.hour}
    )
    plan(api, departure="2027-01-01T09:00")

    later = plan(api, departure="2027-01-01T11:00").json()

    assert len(forecast_requests(provider)) == 1
    assert later["options"][0]["checkpoints"][0]["wind_mph"] == 17


def test_asks_again_when_stored_hours_dont_cover_the_trip(
    api: APIClient, provider: Provider
) -> None:
    plan(api, departure="2027-01-01T09:00")

    later = plan(api, departure="2027-01-04T09:00").json()

    assert len(forecast_requests(provider)) == 2
    assert later["options"][0]["risk"]["miles"]["unknown"] == 0


def test_asks_only_for_cells_not_stored(api: APIClient, provider: Provider) -> None:
    plan(api)
    routes(provider, made_up_route(STRAIGHT, 2), made_up_route(NORTHERN, 2.5))

    plan(api)

    first, *later = map(asked_locations, forecast_requests(provider))
    assert later
    assert not set(first) & {place for places in later for place in places}


def test_forecasts_expire_after_an_hour(
    api: APIClient, provider: Provider, clock: Clock
) -> None:
    plan(api)
    clock.skip(minutes=59)
    plan(api, departure="2027-01-01T10:00")
    assert len(forecast_requests(provider)) == 1

    clock.skip(minutes=1)
    plan(api, departure="2027-01-01T10:00")

    assert len(forecast_requests(provider)) == 2


def test_a_failed_forecast_is_not_kept(api: APIClient, provider: Provider) -> None:
    provider.answers[FORECAST] = lambda _: httpx.Response(502)
    assert plan(api).status_code == 503

    provider.answers[FORECAST] = forecast()

    assert plan(api).status_code == 200


def test_expired_rows_are_deleted_by_later_requests(
    api: APIClient, provider: Provider, clock: Clock
) -> None:
    provider.answer("/search/2/search/", {"results": []})
    plan(api)
    assert StoredForecast.objects.exists()

    clock.skip(days=2)
    api.get("/api/v1/places", {"q": "dallas"}, REMOTE_ADDR="203.0.113.9")

    assert not StoredForecast.objects.exists()
    # Only the new request's own minute and day remain.
    assert RequestCount.objects.count() == 2


@pytest.mark.usefixtures("database_down")
def test_trips_use_live_forecasts_when_the_database_is_down(
    api: APIClient, provider: Provider
) -> None:
    for _ in range(12):
        response = plan(api)
        assert response.status_code == 200
        assert response.json()["options"][0]["risk"]["miles"]["unknown"] == 0

    assert len(forecast_requests(provider)) == 12
