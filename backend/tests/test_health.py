import pytest
from rest_framework.test import APIClient


@pytest.mark.django_db
def test_health_reports_a_reachable_database(api: APIClient) -> None:
    response = api.get("/api/v1/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "database": "up"}


@pytest.mark.usefixtures("database_down")
def test_health_reports_an_unreachable_database_without_failing(
    api: APIClient,
) -> None:
    response = api.get("/api/v1/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "database": "down"}
