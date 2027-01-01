import { type Map as MapLibreMap, Marker } from "maplibre-gl";
import type { RouteOption, TripPlan } from "../../api/trips";
import { formatDuration } from "../../format";
import { totalSeconds, verdict } from "../routes/reasons";

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

type Point = [x: number, y: number];
type Side = "left" | "right" | "top" | "bottom";

interface Place {
  lngLat: [lon: number, lat: number];
  side: Side;
  offset: Point;
  box: Box;
}

const SIDES: Side[] = ["left", "right", "top", "bottom"];
/** From the route to its label, with room for the label's pointer. */
const GAP_PX = 15;
/** A label points at a place this far from the other routes, if there is one. */
const ALONE_PX = 24;
const PLACES_TRIED = 90;
const POINTS_COMPARED = 400;

/** A button on each route with its number, time and verdict. */
export function addRouteLabels(
  map: MapLibreMap,
  plan: TripPlan,
  onSelect: (id: number) => void,
): Map<number, Marker> {
  return new Map(
    plan.options.map((option) => {
      const element = labelElement(option, plan);
      element.addEventListener("click", (event) => {
        event.stopPropagation();
        onSelect(option.id);
      });
      const marker = new Marker({ element })
        .setLngLat(option.shape[0] ?? [0, 0])
        .addTo(map);
      return [option.id, marker];
    }),
  );
}

function labelElement(option: RouteOption, plan: TripPlan): HTMLButtonElement {
  const word = verdict(option, plan);
  const time = formatDuration(totalSeconds(option));
  const element = document.createElement("button");
  element.type = "button";
  element.className = "route-label";
  if (option.no_travel.length > 0) element.classList.add("danger");
  else if (option.id === plan.recommendation.option_id) element.classList.add("best");
  element.ariaLabel = [`Route ${option.id}`, time, word].filter(Boolean).join(", ");

  const number = document.createElement("span");
  number.className = "number";
  number.textContent = String(option.id);
  const words = document.createElement("span");
  words.className = "words";
  words.append(time);
  if (word) {
    const strong = document.createElement("strong");
    strong.textContent = word;
    words.append(strong);
  }
  element.append(number, words);
  return element;
}

/** Puts each label beside its own route. The first route in the list chooses first. */
export function arrangeRouteLabels(
  routes: RouteOption[],
  markers: Map<number, Marker>,
  project: (place: [lon: number, lat: number]) => Point,
  { free, avoid }: { free: Box; avoid: Box[] },
) {
  const lines = routes.map(({ shape }) => filledIn(thinned(shape).map(project), free));
  const taken = [...avoid];
  routes.forEach((route, index) => {
    const marker = markers.get(route.id);
    if (!marker) return;
    const element = marker.getElement();
    element.hidden = false; // A hidden one has no size.
    const place = findPlace(
      route,
      { width: element.offsetWidth, height: element.offsetHeight },
      project,
      lines[index] ?? [],
      lines.filter((_, other) => other !== index).flat(),
      free,
      taken,
    );
    element.hidden = place === null;
    if (!place) return;
    taken.push(place.box);
    element.dataset.side = place.side;
    marker.setLngLat(place.lngLat).setOffset(place.offset);
  });
}

function findPlace(
  route: RouteOption,
  { width, height }: { width: number; height: number },
  project: (place: [lon: number, lat: number]) => Point,
  own: Point[],
  others: Point[],
  free: Box,
  taken: Box[],
): Place | null {
  const candidates: (Place & { cost: number; alone: number })[] = [];
  const last = route.shape.length - 1;
  const step = Math.max(Math.ceil(last / PLACES_TRIED), 1);
  for (let i = 0; i <= last; i += step) {
    const lngLat = route.shape[i] ?? [0, 0];
    const at = project(lngLat);
    if (!contains(free, at)) continue;
    const alone = Math.min(distance(at, others), ALONE_PX);
    for (const side of SIDES) {
      const offset = offsetTo(side, width, height);
      const [x, y] = [at[0] + offset[0], at[1] + offset[1]];
      const box = {
        left: x - width / 2,
        right: x + width / 2,
        top: y - height / 2,
        bottom: y + height / 2,
      };
      if (!isInside(box, free) || taken.some((other) => overlap(box, other))) continue;
      const near = grown(box, 8);
      const cost =
        60 * others.filter((point) => contains(near, point)).length +
        5 * own.filter((point) => contains(box, point)).length +
        60 * awayFromSubject(route, i / last) +
        (side === "top" || side === "bottom" ? 25 : 0);
      candidates.push({ lngLat, side, offset, box, cost, alone });
    }
  }
  // Where routes share a road, a label could mean any of them.
  const mostAlone = Math.max(...candidates.map(({ alone }) => alone));
  return candidates
    .filter(({ alone }) => alone >= mostAlone * 0.9)
    .reduce<(typeof candidates)[number] | null>(
      (best, next) => (best && best.cost <= next.cost ? best : next),
      null,
    );
}

/** How far along the route a place is from its danger, or else from its middle. */
function awayFromSubject({ no_travel, distance_miles }: RouteOption, along: number) {
  const [danger] = no_travel;
  const subject = danger
    ? (danger.from.mile + danger.to.mile) / 2 / distance_miles
    : 0.5;
  return Math.abs(along - subject);
}

function offsetTo(side: Side, width: number, height: number): Point {
  const [across, down] = [width / 2 + GAP_PX, height / 2 + GAP_PX];
  if (side === "left") return [-across, 0];
  if (side === "right") return [across, 0];
  return side === "top" ? [0, -down] : [0, down];
}

export function grown(box: Box, by: number): Box {
  return {
    left: box.left - by,
    right: box.right + by,
    top: box.top - by,
    bottom: box.bottom + by,
  };
}

function overlap(a: Box, b: Box): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

function isInside(a: Box, b: Box): boolean {
  return (
    a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom
  );
}

function contains(box: Box, [x, y]: Point): boolean {
  return x > box.left && x < box.right && y > box.top && y < box.bottom;
}

function distance([x, y]: Point, points: Point[]): number {
  return points.reduce(
    (least, [a, b]) => Math.min(least, Math.hypot(x - a, y - b)),
    Number.POSITIVE_INFINITY,
  );
}

function thinned(shape: RouteOption["shape"]): RouteOption["shape"] {
  const step = Math.ceil(shape.length / POINTS_COMPARED);
  return shape.filter((_, index) => index % step === 0 || index === shape.length - 1);
}

/** Adds points to long straight stretches in view, so a label can't hide one. */
function filledIn(points: Point[], view: Box): Point[] {
  const around = grown(view, 50);
  return points.flatMap((point, index) => {
    const before = points[index - 1];
    if (!before || !(contains(around, point) || contains(around, before))) {
      return [point];
    }
    const [dx, dy] = [point[0] - before[0], point[1] - before[1]];
    const steps = Math.min(Math.ceil(Math.hypot(dx, dy) / 8), 200);
    return [
      ...Array.from({ length: Math.max(steps - 1, 0) }, (_, step): Point => {
        const share = (step + 1) / steps;
        return [before[0] + dx * share, before[1] + dy * share];
      }),
      point,
    ];
  });
}
