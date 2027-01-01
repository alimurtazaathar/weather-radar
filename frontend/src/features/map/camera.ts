import { LngLatBounds, type Map as MapLibreMap } from "maplibre-gl";
import type { RouteOption } from "../../api/trips";
import type { Box } from "./routeLabels";

const MAX_ZOOM = 11;
const MOVE_MS = 900;

/** The camera that shows whole routes in the part of the map that nothing covers. */
export function cameraFor(map: MapLibreMap, routes: RouteOption[]) {
  const bounds = new LngLatBounds();
  for (const { shape } of routes) for (const point of shape) bounds.extend(point);
  const { clientWidth, clientHeight } = map.getContainer();
  const free = freeArea(map);
  const edge = clientWidth < 900 ? 34 : 48;
  return map.cameraForBounds(bounds, {
    padding: {
      left: free.left + edge,
      right: clientWidth - free.right + edge,
      top: free.top + edge,
      bottom: clientHeight - free.bottom + edge,
    },
    maxZoom: MAX_ZOOM,
  });
}

/**
 * Moves the map. Scrolling or dragging, even what is left of an earlier one, would
 * cancel the move, so the map takes no input until it arrives. Returns a way to give
 * it back sooner.
 */
export function moveTo(
  map: MapLibreMap,
  camera: NonNullable<ReturnType<typeof cameraFor>>,
): () => void {
  const inputs = [
    map.dragPan,
    map.scrollZoom,
    map.doubleClickZoom,
    map.touchZoomRotate,
    map.keyboard,
  ];
  const release = () => {
    for (const input of inputs) input.enable();
  };
  map.stop();
  for (const input of inputs) input.disable();
  map.once("moveend", release);
  map.easeTo({ ...camera, duration: MOVE_MS });
  return () => {
    map.off("moveend", release);
    release();
  };
}

/** Where things lie over the map, as they say themselves in `data-covers`. */
export function coveredBoxes(map: MapLibreMap): (Box & { side: string })[] {
  const view = map.getContainer().getBoundingClientRect();
  return [
    ...document.querySelectorAll<HTMLElement>("[data-covers], .maplibregl-ctrl-attrib"),
  ]
    .map((element) => ({ element, box: element.getBoundingClientRect() }))
    .filter(({ box }) => box.width > 0)
    .map(({ element, box }) => ({
      // On a phone the credits go across the whole map.
      side: element.dataset.covers ?? (box.width > view.width / 2 ? "bottom" : ""),
      left: box.left - view.left,
      right: box.right - view.left,
      top: box.top - view.top,
      bottom: box.bottom - view.top,
    }));
}

/** What remains of the map between the things that cover one of its sides. */
export function freeArea(map: MapLibreMap): Box {
  const { clientWidth, clientHeight } = map.getContainer();
  const free = { left: 0, top: 0, right: clientWidth, bottom: clientHeight };
  for (const box of coveredBoxes(map)) {
    if (box.side === "left") free.left = Math.max(free.left, box.right);
    if (box.side === "top") free.top = Math.max(free.top, box.bottom);
    if (box.side === "right") free.right = Math.min(free.right, box.left);
    if (box.side === "bottom") free.bottom = Math.min(free.bottom, box.top);
  }
  return free;
}
