"""Time zones by location. They also tell whether a place is in the contiguous US."""

from zoneinfo import ZoneInfo

from tzfpy import get_tz

from providers.geo import Point

_CONTIGUOUS_US = {
    "America/Boise",
    "America/Chicago",
    "America/Denver",
    "America/Detroit",
    "America/Los_Angeles",
    "America/Menominee",
    "America/New_York",
    "America/Phoenix",
}
_CONTIGUOUS_US_GROUPS = (
    "America/Indiana/",
    "America/Kentucky/",
    "America/North_Dakota/",
)


def us_time_zone(point: Point) -> ZoneInfo | None:
    """The time zone at this point, or None outside the contiguous US."""
    name = get_tz(point.lon, point.lat)
    if name in _CONTIGUOUS_US or name.startswith(_CONTIGUOUS_US_GROUPS):
        return ZoneInfo(name)
    return None
