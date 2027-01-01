import type { FeatureCollection } from "geojson";
import {
  type ExpressionSpecification,
  type GeoJSONSource,
  type LineLayerSpecification,
  type Map as MapLibreMap,
  Marker,
} from "maplibre-gl";
import type { Checkpoint, RestStop, RouteOption } from "../../api/trips";
import { formatDuration } from "../../format";
import { LEVELS, levelOf, UNKNOWN } from "../risk/levels";
import type { Box } from "./routeLabels";

const SOURCE = "routes";
const HIT_LAYER = "routes-hit";
const CHECKPOINTS = "checkpoints";
const INK = "#17211c";
const DOT_GAP_PX = 14;
const EARTH_MILES = 24_901;
/** The width of the whole world at zoom 0. */
export const WORLD_PX = 512;

// About the size of the longest Rest Stop label.
const LABEL_WIDTH_PX = 88;
const LABEL_HEIGHT_PX = 24;
const LABEL_OFFSET_PX = 12;

const LEVEL_COLOR = [
  "match",
  ["get", "level"],
  ...LEVELS.flatMap(({ id, color }) => [id, color]),
  UNKNOWN.color,
] as unknown as ExpressionSpecification;

export function addRouteLayers(
  map: MapLibreMap,
  onSelect: (id: number) => void,
  onOpenCheckpoint: (index: number) => void,
) {
  const beforeId = firstLabelLayer(map);
  map.addSource(SOURCE, { type: "geojson", data: collection([], null, null) });
  map.addSource(CHECKPOINTS, { type: "geojson", data: checkpointDots([], null) });
  const addLine = (
    id: string,
    paint: LineLayerSpecification["paint"],
    levels?: string[],
    cap: "round" | "butt" = "round",
  ) =>
    map.addLayer(
      {
        id,
        type: "line",
        source: SOURCE,
        ...(levels && { filter: ["in", ["get", "level"], ["literal", levels]] }),
        layout: {
          "line-cap": cap,
          "line-join": "round",
          // The main route is drawn last, over the others.
          "line-sort-key": ifMain(1, 0),
        },
        paint: { "line-opacity": ifFaded(0.45, 1), ...paint },
      },
      beforeId,
    );
  addLine("routes-edge", {
    "line-color": INK,
    "line-width": ifMain(16, 11.5),
    "line-opacity": ifFaded(0.12, 0.35),
  });
  addLine("routes-casing", { "line-color": "#fff", "line-width": ifMain(14, 9.5) });
  addLine("routes-line", { "line-color": LEVEL_COLOR, "line-width": ifMain(9, 5.5) }, [
    "low",
    "moderate",
    "high",
    "severe",
  ]);
  // Patterns as well as colors, for the two that matter most.
  addLine(
    "routes-no-travel",
    {
      "line-color": LEVEL_COLOR,
      "line-width": ifMain(11, 7.5),
      "line-dasharray": [1, 0.8],
    },
    ["no_travel"],
    "butt",
  );
  addLine(
    "routes-unknown",
    {
      "line-color": LEVEL_COLOR,
      "line-width": ifMain(7, 4.5),
      "line-dasharray": [0.1, 1.7],
    },
    [UNKNOWN.id],
  );
  // Invisible and wide, so a route is easy to click or tap.
  map.addLayer({
    id: HIT_LAYER,
    type: "line",
    source: SOURCE,
    paint: { "line-width": 24, "line-opacity": 0 },
  });
  map.addLayer({
    id: CHECKPOINTS,
    type: "circle",
    source: CHECKPOINTS,
    // Zooming in shows more of them.
    filter: ["any", ["get", "open"], [">=", ["zoom"], ["get", "from_zoom"]]],
    layout: { "circle-sort-key": ["case", ["get", "open"], 1, 0] },
    paint: {
      "circle-color": LEVEL_COLOR,
      // Small when zoomed out, where many sit close together.
      "circle-radius": [
        "interpolate",
        ["linear"],
        ["zoom"],
        4,
        ["case", ["get", "open"], 8, 3.5],
        7,
        ["case", ["get", "open"], 10, 6.5],
      ],
      "circle-stroke-color": INK,
      "circle-stroke-width": ["case", ["get", "open"], 4, 1.5],
    },
  });
  map.on("click", ({ point }) => {
    // Checkpoints lie on the routes, so they come first. The box suits fingertips.
    const reach = 8;
    const [checkpoint] = map.queryRenderedFeatures(
      [
        [point.x - reach, point.y - reach],
        [point.x + reach, point.y + reach],
      ],
      { layers: [CHECKPOINTS] },
    );
    if (checkpoint) {
      onOpenCheckpoint(Number(checkpoint.properties.index));
      return;
    }
    const [route] = map.queryRenderedFeatures(point, { layers: [HIT_LAYER] });
    if (route) onSelect(Number(route.properties.id));
  });
  for (const layer of [HIT_LAYER, CHECKPOINTS]) {
    map.on("mouseenter", layer, () => {
      map.getCanvas().style.cursor = "pointer";
    });
    map.on("mouseleave", layer, () => {
      map.getCanvas().style.cursor = "";
    });
  }
}

/** The main route is the wide one. */
export function showRoutes(
  map: MapLibreMap,
  options: RouteOption[],
  selectedId: number | null,
  mainId: number | null,
) {
  map
    .getSource<GeoJSONSource>(SOURCE)
    ?.setData(collection(options, selectedId, mainId));
}

export function showCheckpoints(
  map: MapLibreMap,
  checkpoints: Checkpoint[],
  open: number | null,
) {
  map.getSource<GeoJSONSource>(CHECKPOINTS)?.setData(checkpointDots(checkpoints, open));
}

/** A label with its duration at each Rest Stop. Its details are in the route's list. */
export function addRestStopMarkers(map: MapLibreMap, option: RouteOption): Marker[] {
  return option.rest_stops.map((stop) => {
    const duration = formatDuration(stop.duration_seconds);
    const element = document.createElement("div");
    element.className = "rest-stop-marker";
    element.role = "img";
    element.ariaLabel = `Rest Stop on Route ${option.id}, ${duration} at mile ${Math.round(stop.mile)}`;
    element.textContent = `Rest ${duration}`;
    const above = labelIsAbove(stop);
    return new Marker({
      element,
      anchor: above ? "bottom" : "top",
      offset: [0, above ? -LABEL_OFFSET_PX : LABEL_OFFSET_PX],
    })
      .setLngLat([stop.lon, stop.lat])
      .addTo(map);
  });
}

/** Where the labels are once the map shows places at these pixels. */
export function restStopBoxes(
  { rest_stops }: RouteOption,
  project: (place: [lon: number, lat: number]) => [x: number, y: number],
): Box[] {
  return rest_stops.map((stop) => {
    const [x, y] = project([stop.lon, stop.lat]);
    const near = labelIsAbove(stop) ? y - LABEL_OFFSET_PX : y + LABEL_OFFSET_PX;
    const far = labelIsAbove(stop) ? near - LABEL_HEIGHT_PX : near + LABEL_HEIGHT_PX;
    return {
      left: x - LABEL_WIDTH_PX / 2,
      right: x + LABEL_WIDTH_PX / 2,
      top: Math.min(near, far),
      bottom: Math.max(near, far),
    };
  });
}

/** Short and long ones alternate, so using both sides keeps labels apart. */
function labelIsAbove({ duration_seconds }: RestStop): boolean {
  return duration_seconds >= 3600;
}

function ifFaded(faded: number, otherwise: number): ExpressionSpecification {
  return ["case", ["get", "faded"], faded, otherwise];
}

function ifMain(main: number, otherwise: number): ExpressionSpecification {
  return ["case", ["get", "main"], main, otherwise];
}

function collection(
  options: RouteOption[],
  selectedId: number | null,
  mainId: number | null,
): FeatureCollection {
  return {
    type: "FeatureCollection",
    features: options.flatMap((option) =>
      stretchesByLevel(option).map(({ level, first, last }) => ({
        type: "Feature",
        properties: {
          id: option.id,
          level,
          main: option.id === mainId,
          faded: selectedId !== null && option.id !== selectedId,
        },
        geometry: {
          type: "LineString",
          coordinates: option.shape.slice(first, last + 1),
        },
      })),
    ),
  };
}

/** Joins neighbouring Segments of the same level into one line. */
function stretchesByLevel({ checkpoints }: RouteOption) {
  const stretches: { level: string; first: number; last: number }[] = [];
  for (const checkpoint of checkpoints) {
    const level = levelOf(checkpoint.level).id;
    const [first, last] = checkpoint.shape_range;
    const previous = stretches.at(-1);
    if (previous?.level === level) previous.last = last;
    else stretches.push({ level, first, last });
  }
  return stretches;
}

function checkpointDots(
  checkpoints: Checkpoint[],
  open: number | null,
): FeatureCollection {
  const spacing = checkpoints[1]?.mile ?? 0;
  return {
    type: "FeatureCollection",
    features: checkpoints.map(({ lon, lat, level }, index) => ({
      type: "Feature",
      properties: {
        index,
        level: levelOf(level).id,
        open: index === open,
        from_zoom: index === checkpoints.length - 1 ? 0 : dotZoom(index, spacing, lat),
      },
      geometry: { type: "Point", coordinates: [lon, lat] },
    })),
  };
}

/**
 * The zoom from which a Checkpoint's dot has room, so dots never hide the route's colors.
 * Every second one shows at one zoom, every fourth one zoom lower, and so on.
 */
function dotZoom(index: number, spacing: number, lat: number): number {
  if (index === 0) return 0;
  let step = 1;
  while (index % (step * 2) === 0) step *= 2;
  const milesPerPixel = (step * spacing) / DOT_GAP_PX;
  const milesPerPixelAtZoom0 =
    (EARTH_MILES * Math.cos((lat * Math.PI) / 180)) / WORLD_PX;
  return Math.log2(milesPerPixelAtZoom0 / milesPerPixel);
}

/** Place names stay readable above the routes. */
function firstLabelLayer(map: MapLibreMap): string | undefined {
  const { layers } = map.getStyle();
  const lastShape = layers.findLastIndex(({ type }) => type !== "symbol");
  return layers[lastShape + 1]?.id;
}
