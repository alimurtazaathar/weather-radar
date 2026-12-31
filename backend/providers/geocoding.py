"""What the app needs from an address search service."""

from dataclasses import dataclass
from typing import Protocol

from providers.geo import Point


@dataclass(frozen=True)
class Place:
    id: str
    name: str
    point: Point


class GeocodingProvider(Protocol):
    def suggest(self, text: str) -> list[Place]:
        """US places matching partly typed text, best first.

        Raises ProviderUnavailable.
        """
        ...
