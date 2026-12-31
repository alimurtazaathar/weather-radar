import { type Map as MapLibreMap, Marker } from "maplibre-gl";
import type { RouteOption } from "../../api/trips";
import "./trucks.css";

const SVG = "http://www.w3.org/2000/svg";
const TRUCK =
  "M1 5h13v10H1zM15 8h4l4 4v3h-8zM6 14.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM18 14.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z";

/** A truck on each route. Returns the ways to move, fade and remove them. */
export function addTrucks(map: MapLibreMap, options: RouteOption[]) {
  const southToNorth = options.toSorted(
    (a, b) => middleLatitude(a) - middleLatitude(b),
  );
  const trucks = options.map((option) => {
    const element = document.createElement("div");
    element.className = "truck-marker";
    element.role = "img";
    element.ariaLabel = `Truck on Route ${option.id}`;
    element.append(icon(), String(option.id));
    // Different heights keep all of them readable where they share a road, and the
    // tallest in the north keeps them apart elsewhere.
    const place = southToNorth.indexOf(option);
    const height = 7 + place * 25;
    element.style.setProperty("--height", `${height}px`);
    // The poles of higher ones pass behind.
    element.style.zIndex = String(options.length - place);
    const marker = new Marker({ element, anchor: "bottom", offset: [0, -height] })
      .setLngLat(positionAt(option, 0))
      .addTo(map);
    return { option, marker, element };
  });
  return {
    move(hour: number) {
      for (const { option, marker } of trucks) {
        marker.setLngLat(positionAt(option, hour * 3600));
      }
    },
    highlight(selectedId: number | null) {
      for (const { option, element } of trucks) {
        element.classList.toggle(
          "faded",
          selectedId !== null && option.id !== selectedId,
        );
      }
    },
    remove() {
      for (const { marker } of trucks) marker.remove();
    },
  };
}

/** Where the truck is. It stands still while the time passes and the place doesn't. */
function positionAt(
  { shape, shape_seconds: times }: RouteOption,
  seconds: number,
): [number, number] {
  let before = 0;
  let after = shape.length - 1;
  while (after - before > 1) {
    const middle = (before + after) >> 1;
    if ((times[middle] ?? 0) <= seconds) before = middle;
    else after = middle;
  }
  const [lonA, latA] = shape[before] ?? [0, 0];
  const [lonB, latB] = shape[after] ?? [lonA, latA];
  const start = times[before] ?? 0;
  const length = (times[after] ?? start) - start;
  const share = length > 0 ? Math.min(Math.max((seconds - start) / length, 0), 1) : 1;
  return [lonA + (lonB - lonA) * share, latA + (latB - latA) * share];
}

function middleLatitude({ shape }: RouteOption): number {
  return shape.reduce((sum, [, lat]) => sum + lat, 0) / shape.length;
}

function icon(): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  const path = document.createElementNS(SVG, "path");
  path.setAttribute("d", TRUCK);
  svg.append(path);
  return svg;
}
