"""Limits per client on the endpoints that use up outside quotas."""

import hashlib
import hmac
from dataclasses import dataclass
from ipaddress import IPv6Address, ip_address, ip_network

from django.conf import settings
from rest_framework.exceptions import Throttled
from rest_framework.request import Request

from store.requests import count_request

_MINUTE = 60
_DAY = 24 * 60 * _MINUTE


@dataclass(frozen=True)
class Limit:
    name: str
    requests: int
    window_s: int


TRIPS = (Limit("trips-minute", 10, _MINUTE), Limit("trips-day", 100, _DAY))
# TomTom's free searches may run out at 2,500 a month.
PLACES = (Limit("places-minute", 60, _MINUTE), Limit("places-day", 300, _DAY))


def check_limits(request: Request, limits: tuple[Limit, ...]) -> None:
    """Counts the request. Raises Throttled if it is over a limit."""
    client = _client(request)
    keys = {f"{limit.name}:{client}": limit for limit in limits}
    counts = count_request({key: limit.window_s for key, limit in keys.items()})
    if counts is None:
        return
    waits = [
        count.window_ends_in_s
        for key, count in counts.items()
        if count.requests > keys[key].requests
    ]
    if waits:
        raise Throttled(wait=max(waits))


def _client(request: Request) -> str:
    """The client's address, hashed with a secret so that it can't be recovered."""
    # Vercel's Python runtime sets REMOTE_ADDR from the address Vercel itself saw.
    # Forwarding headers read here directly could be faked by the client.
    address = str(request.META.get("REMOTE_ADDR") or "")
    try:
        if isinstance(ip_address(address), IPv6Address):
            # One household or phone gets a whole /64 network.
            address = str(ip_network(f"{address}/64", strict=False))
    except ValueError:
        pass
    return hmac.new(
        settings.CLIENT_HASH_KEY.encode(), address.encode(), hashlib.sha256
    ).hexdigest()
