import type { FeatureCollection } from "geojson";
import {
  type ExpressionSpecification,
  type GeoJSONSource,
  LngLatBounds,
  type Map as MapLibreMap,
  Marker,
} from "maplibre-gl";
import type { Checkpoint, RouteOption } from "../../api/trips";
import { formatDuration } from "../../format";
import { LEVELS, levelOf, UNKNOWN } from "../risk/levels";

const SOURCE = "routes";
const HIT_LAYER = "routes-hit";
const CHECKPOINTS = "checkpoints";
const FADED_OPACITY = 0.3;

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
  map.addSource(SOURCE, { type: "geojson", data: collection([], null) });
  map.addSource(CHECKPOINTS, { type: "geojson", data: checkpointDots([], null) });
  const opacity = ifFaded(FADED_OPACITY, 1);
  const layout = {
    "line-cap": "round",
    "line-join": "round",
    // The selected route is drawn last, over the others.
    "line-sort-key": ifFaded(0, 1),
  } as const;
  map.addLayer(
    {
      id: "routes-outline",
      type: "line",
      source: SOURCE,
      layout,
      paint: {
        "line-color": "#04101f",
        "line-width": 8,
        "line-opacity": opacity,
      },
    },
    beforeId,
  );
  map.addLayer(
    {
      id: "routes-line",
      type: "line",
      source: SOURCE,
      filter: ["!=", ["get", "level"], UNKNOWN.id],
      layout,
      paint: {
        "line-color": LEVEL_COLOR,
        "line-width": 4.5,
        "line-opacity": opacity,
      },
    },
    beforeId,
  );
  map.addLayer(
    {
      id: "routes-line-unknown",
      type: "line",
      source: SOURCE,
      filter: ["==", ["get", "level"], UNKNOWN.id],
      layout: { "line-join": "round", "line-sort-key": ifFaded(0, 1) },
      paint: {
        "line-color": UNKNOWN.color,
        "line-width": 4.5,
        "line-opacity": opacity,
        "line-dasharray": [1.5, 1],
      },
    },
    beforeId,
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
      "circle-stroke-color": ["case", ["get", "open"], "#ffffff", "#04101f"],
      "circle-stroke-width": ["case", ["get", "open"], 3, 1.5],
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
  map.on("mouseenter", HIT_LAYER, () => {
    map.getCanvas().style.cursor = "pointer";
  });
  map.on("mouseleave", HIT_LAYER, () => {
    map.getCanvas().style.cursor = "";
  });
}

export function showRoutes(
  map: MapLibreMap,
  options: RouteOption[],
  selectedId: number | null,
) {
  map.getSource<GeoJSONSource>(SOURCE)?.setData(collection(options, selectedId));
}

export function showCheckpoints(
  map: MapLibreMap,
  checkpoints: Checkpoint[],
  open: number | null,
) {
  map.getSource<GeoJSONSource>(CHECKPOINTS)?.setData(checkpointDots(checkpoints, open));
}

export function fitRoutes(map: MapLibreMap, options: RouteOption[]) {
  const bounds = new LngLatBounds();
  for (const { shape } of options) for (const point of shape) bounds.extend(point);
  if (bounds.isEmpty()) return;
  // The legend covers a large map's left side. Truck markers need room above.
  const narrow = map.getContainer().clientWidth < 600;
  const padding = narrow
    ? { top: 96, right: 24, bottom: 36, left: 24 }
    : { top: 96, right: 48, bottom: 48, left: 120 };
  map.fitBounds(bounds, { padding });
}

/** A numbered button on each route, linking it to its card. */
export function addRouteMarkers(
  map: MapLibreMap,
  options: RouteOption[],
  onSelect: (id: number) => void,
): Map<number, Marker> {
  return new Map(
    options.map((option) => {
      const element = document.createElement("button");
      element.type = "button";
      element.className = "route-marker";
      element.textContent = String(option.id);
      element.ariaLabel = `Route ${option.id}`;
      element.addEventListener("click", (event) => {
        event.stopPropagation();
        onSelect(option.id);
      });
      const others = options.filter(({ id }) => id !== option.id);
      const marker = new Marker({ element })
        .setLngLat(loneliestPoint(option, others))
        .addTo(map);
      return [option.id, marker];
    }),
  );
}

/** A label with its duration at each Rest Stop. Its details are in the route's list. */
export function addRestStopMarkers(map: MapLibreMap, options: RouteOption[]): Marker[] {
  return options.flatMap((option) =>
    option.rest_stops.map((stop) => {
      const duration = formatDuration(stop.duration_seconds);
      const element = document.createElement("div");
      element.className = "rest-stop-marker";
      element.role = "img";
      element.ariaLabel = `Rest Stop on Route ${option.id}, ${duration} at mile ${Math.round(stop.mile)}`;
      element.textContent = `Rest ${duration}`;
      // Short and long ones alternate, so using both sides keeps labels apart.
      const above = stop.duration_seconds >= 3600;
      return new Marker({
        element,
        anchor: above ? "bottom" : "top",
        offset: [0, above ? -8 : 8],
      })
        .setLngLat([stop.lon, stop.lat])
        .addTo(map);
    }),
  );
}

export function styleRouteMarkers(
  markers: Map<number, Marker>,
  selectedId: number | null,
) {
  for (const [id, marker] of markers) {
    const element = marker.getElement();
    element.ariaPressed = String(id === selectedId);
    element.classList.toggle("faded", selectedId !== null && id !== selectedId);
  }
}

function ifFaded(faded: number, otherwise: number): ExpressionSpecification {
  return ["case", ["get", "faded"], faded, otherwise];
}

function collection(
  options: RouteOption[],
  selectedId: number | null,
): FeatureCollection {
  return {
    type: "FeatureCollection",
    features: options.flatMap((option) =>
      stretchesByLevel(option).map(({ level, first, last }) => ({
        type: "Feature",
        properties: {
          id: option.id,
          level,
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
  return {
    type: "FeatureCollection",
    features: checkpoints.map(({ lon, lat, level }, index) => ({
      type: "Feature",
      properties: { index, level: levelOf(level).id, open: index === open },
      geometry: { type: "Point", coordinates: [lon, lat] },
    })),
  };
}

/** Place names stay readable above the routes. */
function firstLabelLayer(map: MapLibreMap): string | undefined {
  const { layers } = map.getStyle();
  const lastShape = layers.findLastIndex(({ type }) => type !== "symbol");
  return layers[lastShape + 1]?.id;
}

/** The middle of the route, or where it is farthest from the others. */
function loneliestPoint(option: RouteOption, others: RouteOption[]): [number, number] {
  const points = thinned(option.shape);
  const otherPoints = others.flatMap(({ shape }) => thinned(shape));
  let best = points[Math.floor(points.length / 2)] ?? [0, 0];
  let farthest = 0;
  for (const [lon, lat] of points) {
    const gap = Math.min(
      ...otherPoints.map(([otherLon, otherLat]) =>
        Math.hypot(lon - otherLon, lat - otherLat),
      ),
    );
    if (Number.isFinite(gap) && gap > farthest) {
      farthest = gap;
      best = [lon, lat];
    }
  }
  return best;
}

function thinned(shape: RouteOption["shape"]): RouteOption["shape"] {
  const step = Math.ceil(shape.length / 100);
  return shape.filter((_, index) => index % step === 0);
}
