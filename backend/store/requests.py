"""Counts requests per client."""

from collections.abc import Mapping
from dataclasses import dataclass

from django.db import connection, models
from django.utils import timezone

from store.database import attempt
from store.models import RequestCount, StoredForecast

_DELETE_AT_ONCE = 1000


@dataclass(frozen=True)
class Count:
    requests: int
    window_ends_in_s: int


def count_request(windows: Mapping[str, int]) -> dict[str, Count] | None:
    """Adds one request to each client's window, given how many seconds windows last.

    A window starts with its first request. None if the database is unavailable.
    """
    now = int(timezone.now().timestamp())
    counts = attempt(lambda: _add(windows, now))
    if counts and any(count.requests == 1 for count in counts.values()):
        # There is no scheduled cleanup, so new windows pay for it.
        attempt(_delete_expired)
    return counts


def _add(windows: Mapping[str, int], now: int) -> dict[str, Count]:
    rows = ", ".join(["(%s, 1, %s)"] * len(windows))
    values = [value for client, s in windows.items() for value in (client, now + s)]
    with connection.cursor() as cursor:
        cursor.execute(
            f"""
            INSERT INTO weather_aware_request_count AS c
                (client, requests, window_ends)
            VALUES {rows}
            ON CONFLICT (client) DO UPDATE SET
                requests =
                    CASE WHEN c.window_ends <= %s THEN 1 ELSE c.requests + 1 END,
                window_ends =
                    CASE WHEN c.window_ends <= %s THEN excluded.window_ends
                    ELSE c.window_ends END
            RETURNING client, requests, window_ends
            """,
            [*values, now, now],
        )
        return {
            client: Count(requests, window_ends - now)
            for client, requests, window_ends in cursor.fetchall()
        }


def _delete_expired() -> None:
    now = timezone.now()
    _delete(StoredForecast.objects.filter(expires_at__lte=now))
    _delete(RequestCount.objects.filter(window_ends__lte=int(now.timestamp())))


def _delete[M: models.Model](rows: models.QuerySet[M]) -> None:
    # Rows another request is using are left for the next cleanup.
    unused = rows.select_for_update(skip_locked=True).values("pk")[:_DELETE_AT_ONCE]
    rows.model._default_manager.filter(pk__in=unused).delete()
