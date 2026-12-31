"""Uses the database without depending on it."""

import logging
import time
from collections.abc import Callable

from django.db import Error, connection, transaction

logger = logging.getLogger(__name__)

# After a failure, requests go on without the database for this long instead of each
# waiting for it to fail again.
_PAUSE_S = 30
_paused_until = 0.0


def attempt[T](work: Callable[[], T]) -> T | None:
    """Runs `work` in one transaction. None if the database is unavailable."""
    global _paused_until
    if time.monotonic() < _paused_until:
        return None
    try:
        with transaction.atomic():
            if connection.vendor == "postgresql":
                with connection.cursor() as cursor:
                    # Set per transaction, because the pooler shares connections.
                    cursor.execute("SET LOCAL statement_timeout = '2s'")
            return work()
    except Error as error:
        # The message can name the host and user, so log only the type.
        logger.warning("Going on without the database: %s", type(error).__name__)
        _paused_until = time.monotonic() + _PAUSE_S
        return None
