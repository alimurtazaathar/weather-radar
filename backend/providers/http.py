"""Requests to outside services that always end in time."""

import time
from typing import Any

import httpx


class Deadline:
    """When everything done for one request must have ended."""

    def __init__(self, seconds: float) -> None:
        self._ends = time.monotonic() + seconds

    def remaining_s(self) -> float:
        return max(self._ends - time.monotonic(), 0)

    def sleep(self, seconds: float) -> bool:
        """False, without waiting, if that would leave no time."""
        if seconds >= self.remaining_s():
            return False
        time.sleep(seconds)
        return True


def fetch(
    method: str,
    url: str,
    *,
    deadline: Deadline,
    timeout_s: float,
    params: Any = None,
    data: Any = None,
) -> httpx.Response:
    """Like `httpx.request`, but the timeout covers the whole response.

    httpx itself allows that long for each part, so a trickle could last forever.
    """
    timeout_s = min(timeout_s, deadline.remaining_s())
    if timeout_s <= 0:
        raise httpx.PoolTimeout("no time left")
    ends = time.monotonic() + timeout_s
    body = bytearray()
    with httpx.stream(
        method, url, params=params, data=data, timeout=timeout_s
    ) as response:
        for part in response.iter_bytes():
            body += part
            if time.monotonic() > ends:
                raise httpx.ReadTimeout("took too long")
    # The body is already decompressed, so headers about its encoding must go.
    kept = {k: v for k, v in response.headers.items() if k == "retry-after"}
    return httpx.Response(response.status_code, headers=kept, content=bytes(body))
