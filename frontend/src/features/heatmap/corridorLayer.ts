import type { CanvasSource, Map as MapLibreMap } from "maplibre-gl";
import type { Heatmap, HeatmapLayer } from "../../api/trips";
import { HeatField } from "./heatField";

const CORRIDOR = "corridor";

/** Shows a trip's weather on the map. Returns the way to repaint and to remove it. */
export function addCorridor(map: MapLibreMap, heatmap: Heatmap) {
  const field = new HeatField(heatmap);
  map.addSource(CORRIDOR, {
    type: "canvas",
    canvas: field.canvas,
    coordinates: field.coordinates,
    animate: false,
  });
  map.addLayer(
    {
      id: CORRIDOR,
      type: "raster",
      source: CORRIDOR,
      paint: { "raster-fade-duration": 0, "raster-resampling": "linear" },
    },
    firstRoadLayer(map),
  );
  return {
    paint(layer: HeatmapLayer, hour: number) {
      field.paint(layer, hour);
      // Copies the canvas to the map once. A repaint alone would not.
      const source = map.getSource<CanvasSource>(CORRIDOR);
      source?.play();
      source?.pause();
    },
    remove() {
      // The map may be gone already, along with everything on it.
      if (!map.style) return;
      map.removeLayer(CORRIDOR);
      map.removeSource(CORRIDOR);
    },
  };
}

/** Weather covers land, water and buildings, and stays under roads and names. */
function firstRoadLayer(map: MapLibreMap): string | undefined {
  const { layers } = map.getStyle();
  const road = layers.find(
    ({ metadata }) => (metadata as { group?: string } | undefined)?.group === "road",
  );
  // The route layers are always there, whatever the style.
  return (road ?? layers.find(({ id }) => id.startsWith("routes-")))?.id;
}
