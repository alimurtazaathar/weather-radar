import httpx
import pytest
from rest_framework.test import APIClient

from tests.conftest import Provider, sample

SEARCH = "/search/2/search/"


def test_suggests_matching_places_with_their_time_zones(
    api: APIClient, provider: Provider
) -> None:
    provider.answer(SEARCH, sample("search-cities"))

    response = api.get("/api/v1/places", {"q": "houst"})

    assert response.status_code == 200
    places = response.json()["places"]
    assert places[0] == {
        "id": "Gi9henYHQhF2h52gUabgTA",
        "name": "Houston, TX",
        "lat": 29.760803,
        "lon": -95.369506,
        "time_zone": "America/Chicago",
    }
    assert [place["name"] for place in places[1:3]] == ["Houston, MS", "Houston, OH"]
    assert places[2]["time_zone"] == "America/New_York"
    assert provider.requests[0].url.params["countrySet"] == "US"


def test_suggests_street_addresses(api: APIClient, provider: Provider) -> None:
    provider.answer(SEARCH, sample("search-addresses"))

    response = api.get("/api/v1/places", {"q": "1600 pennsylvania ave / washi?"})

    assert (
        response.json()["places"][0]["name"]
        == "1600 Pennsylvania Avenue Northwest, Washington, DC 20500"
    )
    assert "%2F%20washi%3F.json" in str(provider.requests[0].url)


@pytest.mark.parametrize(
    ("name", "lat", "lon"),
    [("Anchorage, AK", 61.2, -149.9), ("Honolulu, HI", 21.3, -157.8)],
)
def test_leaves_out_places_outside_the_contiguous_us(
    api: APIClient, provider: Provider, name: str, lat: float, lon: float
) -> None:
    result = {
        "id": "x",
        "address": {"freeformAddress": name},
        "position": {"lat": lat, "lon": lon},
    }
    provider.answer(SEARCH, {"results": [result]})

    assert api.get("/api/v1/places", {"q": name}).json() == {"places": []}


@pytest.mark.parametrize("query", [{}, {"q": " ho "}, {"q": "x" * 201}])
def test_text_must_be_long_enough_to_search(
    api: APIClient, provider: Provider, query: dict[str, str]
) -> None:
    response = api.get("/api/v1/places", query)

    assert response.status_code == 400
    assert "q" in response.json()["error"]["fields"]
    assert provider.requests == []


def test_search_failure_is_service_unavailable(
    api: APIClient, provider: Provider
) -> None:
    provider.fail(SEARCH, httpx.ReadTimeout("slow"))

    response = api.get("/api/v1/places", {"q": "houston"})

    assert response.status_code == 503
    assert response.json()["error"]["code"] == "service_unavailable"
