"""The grid of cells that share one forecast each."""

from collections.abc import Callable, Collection
from dataclasses import dataclass
from math import floor
from typing import NamedTuple

from providers.geo import Point

# The provider allows 600 locations a minute, so two trips can be planned in one.
MAX_CELLS = 300

# Fixed sizes, so that trips of similar length use the same cells.
_CELL_DEGREES = (0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.75, 1.0, 1.5, 2.0, 3.0)


class Cell(NamedTuple):
    row: int
    column: int


@dataclass(frozen=True)
class Grid:
    """Square cells in degrees, counted from latitude and longitude zero."""

    cell_degrees: float

    def cell_at(self, point: Point) -> Cell:
        return Cell(
            floor(point.lat / self.cell_degrees), floor(point.lon / self.cell_degrees)
        )

    def center(self, cell: Cell) -> Point:
        return Point(
            round((cell.row + 0.5) * self.cell_degrees, 4),
            round((cell.column + 0.5) * self.cell_degrees, 4),
        )


def finest_grid(cells_needed: Callable[[Grid], Collection[Cell]]) -> Grid:
    """The smallest cells that keep the number needed within MAX_CELLS."""
    grids = [Grid(degrees) for degrees in _CELL_DEGREES]
    return next(
        (grid for grid in grids if len(cells_needed(grid)) <= MAX_CELLS), grids[-1]
    )
