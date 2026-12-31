"""Limits per client on the endpoints that use up outside quotas."""

import pytest
from rest_framework.test import APIClient

from store.models import RequestCount
from tests.conftest import Clock, Provider, sample
from tests.test_places import SEARCH
from tests.test_trip_weather import STRAIGHT, routes
from tests.test_trips import made_up_route, plan

pytestmark = pytest.mark.usefixtures("calm_weather")


@pytest.fixture(autouse=True)
def working_services(clock: Clock, provider: Provider) -> None:
    routes(provider, made_up_route(STRAIGHT, 2))
    provider.answer(SEARCH, sample("search-cities"))


def search(api: APIClient, client: str = "203.0.113.5", **headers: str) -> int:
    response = api.get(
        "/api/v1/places", {"q": "houston"}, REMOTE_ADDR=client, headers=headers
    )
    return response.status_code


def test_trips_are_limited_and_say_when_to_retry(
    api: APIClient, provider: Provider, clock: Clock
) -> None:
    assert [plan(api).status_code for _ in range(10)] == [200] * 10
    clock.skip(seconds=20)
    asked = len(provider.requests)

    response = plan(api)

    assert response.status_code == 429
    assert response["Retry-After"] == "40"
    assert response.json()["error"] == {
        "code": "rate_limited",
        "message": "Too many requests. Try again in 40 seconds.",
        "fields": {},
    }
    assert len(provider.requests) == asked

    clock.skip(seconds=40)
    assert plan(api).status_code == 200


def test_searches_are_limited_apart_from_trips(api: APIClient) -> None:
    assert {search(api, "127.0.0.1") for _ in range(60)} == {200}

    assert search(api, "127.0.0.1") == 429
    assert plan(api).status_code == 200


def test_a_client_cant_use_up_the_search_quota_in_a_day(
    api: APIClient, clock: Clock
) -> None:
    for _ in range(5):
        assert {search(api) for _ in range(60)} == {200}
        clock.skip(minutes=1)

    response = api.get("/api/v1/places", {"q": "houston"}, REMOTE_ADDR="203.0.113.5")

    assert response.status_code == 429
    assert response.json()["error"]["message"].endswith("Try again in 24 hours.")


def test_each_client_has_its_own_limit(api: APIClient) -> None:
    for _ in range(61):
        search(api)

    assert search(api) == 429
    assert search(api, "203.0.113.6") == 200


@pytest.mark.parametrize("header", ["X-Forwarded-For", "X_Forwarded_For", "Forwarded"])
def test_a_client_cant_pose_as_others(api: APIClient, header: str) -> None:
    for n in range(60):
        search(api, **{header: f"198.51.100.{n}"})

    assert search(api, **{header: "198.51.100.200"}) == 429


def test_ipv6_addresses_of_one_network_share_a_limit(api: APIClient) -> None:
    for n in range(60):
        search(api, f"2001:db8:1:2::{n:x}")

    assert search(api, "2001:db8:1:2:ffff::1") == 429
    assert search(api, "2001:db8:1:3::1") == 200


def test_invalid_input_doesnt_count(api: APIClient) -> None:
    for _ in range(11):
        assert plan(api, load_lb=-1).status_code == 400

    assert plan(api).status_code == 200


def test_client_addresses_are_not_stored(api: APIClient) -> None:
    search(api, "203.0.113.5")

    stored = [count.client for count in RequestCount.objects.all()]
    assert stored
    assert not any("203.0.113" in client for client in stored)


@pytest.mark.usefixtures("database_down")
def test_limits_dont_block_anyone_when_the_database_is_down(api: APIClient) -> None:
    assert {search(api) for _ in range(61)} == {200}
