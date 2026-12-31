from collections.abc import Iterator
from unittest.mock import patch

import pytest
from django.db import OperationalError, connection
from rest_framework.test import APIClient


@pytest.fixture
def api() -> APIClient:
    return APIClient(raise_request_exception=False)


@pytest.fixture
def database_down(db: None) -> Iterator[None]:
    error = OperationalError("connection refused")
    with patch.object(connection, "cursor", side_effect=error):
        yield
