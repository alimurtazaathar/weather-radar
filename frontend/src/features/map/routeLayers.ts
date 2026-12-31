import type { FeatureCollection } from "geojson";
import {
  type ExpressionSpecification,
  type GeoJSONSource,
  LngLatBounds,
  type Map as MapLibreMap,
  Marker,
} from "maplibre-gl";
import type { RouteOption } from "../../api/trips";

const SOURCE = "routes";
const HIT_LAYER = "routes-hit";
const FADED_OPACITY = 0.3;

export function addRouteLayers(map: MapLibreMap, onSelect: (id: number) => void) {
  const beforeId = firstLabelLayer(map);
  map.addSource(SOURCE, { type: "geojson", data: collection([], null) });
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
      layout,
      paint: {
        "line-color": "#2dd4bf",
        "line-width": 4.5,
        "line-opacity": opacity,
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
  map.on("click", HIT_LAYER, ({ features }) => {
    const id = features?.[0]?.properties.id;
    if (typeof id === "number") onSelect(id);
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

export function fitRoutes(map: MapLibreMap, options: RouteOption[]) {
  const bounds = new LngLatBounds();
  for (const { shape } of options) for (const point of shape) bounds.extend(point);
  if (!bounds.isEmpty()) map.fitBounds(bounds, { padding: 48 });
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
    features: options.map(({ id, shape }) => ({
      type: "Feature",
      properties: { id, faded: selectedId !== null && id !== selectedId },
      geometry: { type: "LineString", coordinates: shape },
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
