import type { Heatmap, HeatmapLayer } from "../../api/trips";
import { LEVELS, UNKNOWN } from "../risk/levels";

export const HOURS = 48;

type Corner = [lon: number, lat: number];

/** Stands for a corner that has no cell. */
const NONE = -1;

// The picture is stretched over the map, so its size only affects smoothness.
const MAX_SIDE_PX = 480;
const MIN_CELL_PX = 4;
const MAX_CELL_PX = 12;

// Low is faint, so the map stays clear where there is nothing to see.
const LEVEL_OPACITY = [0.1, 0.42, 0.52, 0.58, 0.55];
const COLORS_PER_LEVEL = 64;
const COLORS = blendedColors();

const STRIPE_PX = 6;
const STRIPE = [...rgb(UNKNOWN.color), 175] as const;
const GAP = [...rgb(UNKNOWN.color), 60] as const;
/** No Travel is striped, as on the routes, from halfway between it and Severe. */
const NO_TRAVEL_FROM = 3.5;
const NO_TRAVEL_STRIPE = rgb("#f2b4b8");
/** Each pixel blends the cells in three rows and columns, which rounds off areas. */
const BLENDED = 9;

/**
 * Paints one trip's Corridor onto a canvas, blending neighbouring cells and hours.
 *
 * Everything that stays the same between hours is worked out once, so painting is quick
 * enough for every frame.
 */
export class HeatField {
  readonly canvas = document.createElement("canvas");
  /** Top left, top right, bottom right and bottom left, as a canvas source expects. */
  readonly coordinates: [Corner, Corner, Corner, Corner];

  private readonly context: CanvasRenderingContext2D | null;
  private readonly image: ImageData;
  /** Levels by layer, cell and hour. Unknown is NaN. */
  private readonly levels: Record<HeatmapLayer, Float32Array>;
  private readonly cellCount: number;

  // For each painted pixel: its place, the cells around it, their weights, and how
  // much it fades at the Corridor's edge.
  private readonly pixels: Int32Array;
  private readonly corners: Int32Array;
  private readonly weights: Float32Array;
  private readonly fades: Float32Array;

  constructor({ cells, cell_degrees: size, levels }: Heatmap) {
    this.cellCount = cells.length;
    this.levels = {
      risk: decode(levels.risk),
      wind: decode(levels.wind),
      rain: decode(levels.rain),
      snow: decode(levels.snow),
    };

    // One empty cell all around leaves room for the edge to fade out.
    const rows = cells.map(([row]) => row);
    const columns = cells.map(([, column]) => column);
    const firstRow = Math.min(...rows) - 1;
    const firstColumn = Math.min(...columns) - 1;
    const rowCount = Math.max(...rows) - firstRow + 2;
    const columnCount = Math.max(...columns) - firstColumn + 2;
    const south = firstRow * size;
    const north = south + rowCount * size;
    const west = firstColumn * size;
    const east = west + columnCount * size;
    this.coordinates = [
      [west, north],
      [east, north],
      [east, south],
      [west, south],
    ];

    const cellPx = Math.min(
      Math.max(Math.floor(MAX_SIDE_PX / Math.max(columnCount, rowCount)), MIN_CELL_PX),
      MAX_CELL_PX,
    );
    // The map stretches the picture evenly in its own projection, where rows of equal
    // latitude grow taller to the north.
    const top = mercator(north);
    const bottom = mercator(south);
    const width = columnCount * cellPx;
    const height = Math.round((width * (top - bottom)) / radians(east - west));
    this.canvas.width = width;
    this.canvas.height = height;
    this.context = this.canvas.getContext("2d");
    this.image = new ImageData(width, height);

    const cellAt = new Int32Array(rowCount * columnCount).fill(NONE);
    cells.forEach(([row, column], index) => {
      cellAt[(row - firstRow) * columnCount + column - firstColumn] = index;
    });
    function cellIn(row: number, column: number): number {
      const inside = row >= 0 && row < rowCount && column >= 0 && column < columnCount;
      return inside ? (cellAt[row * columnCount + column] ?? NONE) : NONE;
    }

    const pixels: number[] = [];
    const corners: number[] = [];
    const weights: number[] = [];
    const fades: number[] = [];
    for (let y = 0; y < height; y++) {
      const lat = latitude(top - ((y + 0.5) / height) * (top - bottom));
      // Counted between cell centers, where a cell's own level applies fully.
      const down = (lat - south) / size - 0.5;
      for (let x = 0; x < width; x++) {
        const across = (x + 0.5) / cellPx - 0.5;
        const around = cellsAround(down, across);
        const found = around.map(([r, c]) => cellIn(r, c));
        const covered = around.reduce(
          (sum, [, , weight], i) => (found[i] === NONE ? sum : sum + weight),
          0,
        );
        if (covered === 0) continue;
        pixels.push(y * width + x);
        around.forEach(([, , weight], i) => {
          const cell = found[i] ?? NONE;
          // A missing corner points at any cell and counts for nothing.
          corners.push(cell === NONE ? 0 : cell);
          weights.push(cell === NONE ? 0 : weight / covered);
        });
        fades.push(edgeFade(covered));
      }
    }
    this.pixels = Int32Array.from(pixels);
    this.corners = Int32Array.from(corners);
    this.weights = Float32Array.from(weights);
    this.fades = Float32Array.from(fades);
  }

  /** `hour` is counted from departure and may lie between two whole hours. */
  paint(layer: HeatmapLayer, hour: number) {
    const { known, sums } = this.at(layer, hour);
    const { pixels, corners, weights, fades } = this;
    const { data, width } = this.image;
    for (let i = 0; i < pixels.length; i++) {
      let share = 0;
      let sum = 0;
      for (let corner = i * BLENDED; corner < (i + 1) * BLENDED; corner++) {
        const cell = corners[corner] as number;
        const weight = weights[corner] as number;
        share += weight * (known[cell] as number);
        sum += weight * (sums[cell] as number);
      }
      const pixel = pixels[i] as number;
      const at = pixel * 4;
      const fade = fades[i] as number;
      if (share >= 0.5) {
        const level = sum / share;
        const color = Math.round(level * COLORS_PER_LEVEL) * 4;
        data[at] = COLORS[color] as number;
        data[at + 1] = COLORS[color + 1] as number;
        data[at + 2] = COLORS[color + 2] as number;
        data[at + 3] = (COLORS[color + 3] as number) * fade;
        if (
          level >= NO_TRAVEL_FROM &&
          diagonal(pixel, width) % (STRIPE_PX * 2) < STRIPE_PX
        ) {
          data[at] = NO_TRAVEL_STRIPE[0];
          data[at + 1] = NO_TRAVEL_STRIPE[1];
          data[at + 2] = NO_TRAVEL_STRIPE[2];
        }
      } else {
        const color = diagonal(pixel, width) % STRIPE_PX < STRIPE_PX / 2 ? STRIPE : GAP;
        data[at] = color[0];
        data[at + 1] = color[1];
        data[at + 2] = color[2];
        data[at + 3] = color[3] * fade;
      }
    }
    this.context?.putImageData(this.image, 0, 0);
  }

  /**
   * Each cell between two hours: how much of its forecast is known, and its level times
   * that share. An Unknown hour never pulls the level toward Low.
   */
  private at(layer: HeatmapLayer, hour: number) {
    const levels = this.levels[layer];
    const before = Math.min(Math.floor(hour), HOURS - 1);
    const later = hour - before;
    const known = new Float32Array(this.cellCount);
    const sums = new Float32Array(this.cellCount);
    for (let cell = 0; cell < this.cellCount; cell++) {
      const start = cell * (HOURS + 1) + before;
      const a = levels[start] as number;
      const b = levels[start + 1] as number;
      const shareA = Number.isNaN(a) ? 0 : 1 - later;
      const shareB = Number.isNaN(b) ? 0 : later;
      known[cell] = shareA + shareB;
      sums[cell] = (shareA && shareA * a) + (shareB && shareB * b);
    }
    return { known, sums };
  }
}

function decode(cells: string[]): Float32Array {
  // "-" is not a number, so Unknown becomes NaN.
  return Float32Array.from(cells.join(""), Number);
}

/** A row of colors from Low to No Travel, so blends pass through the levels between. */
function blendedColors(): Uint8ClampedArray {
  const stops = LEVELS.map(({ color }, level) => [
    ...rgb(color),
    (LEVEL_OPACITY[level] ?? 1) * 255,
  ]);
  const last = stops.length - 1;
  const colors = new Uint8ClampedArray((last * COLORS_PER_LEVEL + 1) * 4);
  for (let i = 0; i <= last * COLORS_PER_LEVEL; i++) {
    const level = Math.min(Math.floor(i / COLORS_PER_LEVEL), last - 1);
    const share = i / COLORS_PER_LEVEL - level;
    const from = stops[level] ?? [];
    const to = stops[level + 1] ?? [];
    from.forEach((value, channel) => {
      colors[i * 4 + channel] = value + ((to[channel] ?? 0) - value) * share;
    });
  }
  return colors;
}

function rgb(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16);
  return [value >> 16, (value >> 8) & 255, value & 255];
}

/** Counts up from corner to corner, for stripes. */
function diagonal(pixel: number, width: number): number {
  return (pixel % width) + Math.floor(pixel / width);
}

/**
 * The cells in the three rows and columns around a place, with smooth weights that add up
 * to one. The place is counted between cell centers.
 */
function cellsAround(down: number, across: number) {
  const row = Math.round(down);
  const column = Math.round(across);
  const columnWeights = smoothWeights(across - column);
  return smoothWeights(down - row).flatMap((rowWeight, r) =>
    columnWeights.map(
      (columnWeight, c) =>
        [row + r - 1, column + c - 1, rowWeight * columnWeight] as const,
    ),
  );
}

/**
 * How visible a pixel is, from the share of cells around it that are in the Corridor:
 * fully inside, fading outside its cells.
 */
function edgeFade(covered: number): number {
  // Straight edges cover half, so cells there keep their full color.
  const share = Math.min(Math.max((covered - 0.1) / 0.4, 0), 1);
  return share * share * (3 - 2 * share);
}

/** Weights of the cell before, at and after a place `offset` cells from the middle one. */
function smoothWeights(offset: number): [number, number, number] {
  return [(0.5 - offset) ** 2 / 2, 0.75 - offset ** 2, (0.5 + offset) ** 2 / 2];
}

function radians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

function mercator(lat: number): number {
  return Math.log(Math.tan(Math.PI / 4 + radians(lat) / 2));
}

function latitude(y: number): number {
  return ((2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180) / Math.PI;
}
