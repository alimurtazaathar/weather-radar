"""When the truck reaches each part of a route."""

from dataclasses import dataclass
from datetime import datetime, timedelta


@dataclass(frozen=True)
class Timeline:
    """Turns driving time into clock time. The only place that does."""

    departure: datetime
    driving_s: float

    def clock_at(self, driving_s: float) -> datetime:
        return self.departure + timedelta(seconds=driving_s)

    def since_departure(self, driving_s: float) -> timedelta:
        return self.clock_at(driving_s) - self.departure

    @property
    def arrival(self) -> datetime:
        return self.clock_at(self.driving_s)

    @property
    def travel_time(self) -> timedelta:
        return self.arrival - self.departure
