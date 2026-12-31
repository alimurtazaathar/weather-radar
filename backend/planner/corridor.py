"""The weather across the Corridor for every hour of the heatmap."""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from math import cos, floor, radians, sqrt

from planner.grid import Cell, Grid
from planner.weather import conditions_at
from providers.geo import METERS_PER_MILE, Point
from providers.routing import Route
from providers.weather import HOUR, HourlyForecast
from risk import Hazard, RiskLevel, hazard_level, worst_level

# The slider covers this long after departure, both ends included.
HEATMAP_HOURS = 48
HEATMAP_REACH = timedelta(hours=HEATMAP_HOURS)

# At least this far to each side of a route. Whole cells are used, so it is usually
# more. A wider band would need larger, less accurate cells.
_REACH_MILES = 10
_MILES_PER_DEGREE = 69.1
# Close enough together that no cell within reach is missed.
_STEP_M = 5 * METERS_PER_MILE


@dataclass(frozen=True)
class CellLevels:
    """One cell's Risk Levels, one for each hour from departure. `None` is Unknown."""

    cell: Cell
    overall: Sequence[RiskLevel | None]
    by_hazard: Mapping[Hazard, Sequence[RiskLevel | None]]


@dataclass(frozen=True)
class Heatmap:
    cell_degrees: float
    cells: Sequence[CellLevels]


def points_along(route: Route) -> list[Point]:
    """Evenly spaced points that stand for the whole route."""
    steps = int(route.distance_m // _STEP_M) + 1
    distances = [*(step * _STEP_M for step in range(steps)), route.distance_m]
    return [route.position_at(distance).point for distance in distances]


def corridor_cells(grid: Grid, points: Sequence[Point]) -> list[Cell]:
    """Every cell that is at least partly within reach of a point."""
    size = grid.cell_degrees
    reach = _REACH_MILES / _MILES_PER_DEGREE
    cells: dict[Cell, None] = {}
    for lat, lon in points:
        shrink = cos(radians(lat))
        for row in range(floor((lat - reach) / size), floor((lat + reach) / size) + 1):
            # From the point to the nearest edge of this row.
            north = max(row * size - lat, 0, lat - (row + 1) * size)
            east = sqrt(max(reach**2 - north**2, 0)) / shrink
            first, last = floor((lon - east) / size), floor((lon + east) / size)
            for column in range(first, last + 1):
                cells[Cell(row, column)] = None
    return list(cells)


def heatmap(
    grid: Grid,
    cells: Sequence[Cell],
    forecasts: Mapping[Point, HourlyForecast],
    departure: datetime,
    load_lb: int,
) -> Heatmap:
    hours = [departure + hour * HOUR for hour in range(HEATMAP_HOURS + 1)]
    return Heatmap(
        grid.cell_degrees,
        [
            _cell_levels(cell, forecasts.get(grid.center(cell)), hours, load_lb)
            for cell in cells
        ],
    )


def _cell_levels(
    cell: Cell,
    forecast: HourlyForecast | None,
    hours: Sequence[datetime],
    load_lb: int,
) -> CellLevels:
    weather = [conditions_at(forecast, hour) for hour in hours]
    by_hazard = {
        Hazard.WIND: [hazard_level(Hazard.WIND, w.wind_mph, load_lb) for w in weather],
        Hazard.RAIN: [hazard_level(Hazard.RAIN, w.rain_in, load_lb) for w in weather],
        Hazard.SNOW: [hazard_level(Hazard.SNOW, w.snow_in, load_lb) for w in weather],
    }
    overall = [worst_level(levels) for levels in zip(*by_hazard.values(), strict=True)]
    return CellLevels(cell, overall, by_hazard)
