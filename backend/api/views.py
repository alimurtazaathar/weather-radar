import logging

from django.db import Error, connection
from rest_framework.decorators import api_view
from rest_framework.request import Request
from rest_framework.response import Response

logger = logging.getLogger(__name__)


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
