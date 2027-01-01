import type { Checkpoint, Hazard, RouteOption, TripPlan } from "../../api/trips";

type Stretch = RouteOption["no_travel"][number];
type Trip = Pick<TripPlan, "departure" | "origin">;

const HAZARDS: Hazard[] = ["wind", "rain", "snow"];
const DAY_MS = 24 * 60 * 60 * 1000;

export const list = new Intl.ListFormat("en-US");

/** The hazards that decide a route's No Travel miles. */
export function dangerHazards({ checkpoints }: RouteOption): string[] {
  const dangerous = checkpoints.filter(({ level }) => level === "no_travel");
  const found = HAZARDS.filter((hazard) => dangerous.some((c) => isCause(c, hazard)));
  return found.length > 0 ? found : ["weather"];
}

/** Where a No Travel stretch is, why, and when the truck would be there. */
export function dangerText(
  stretch: Stretch,
  { checkpoints }: RouteOption,
  trip: Trip,
): string {
  const inside = checkpoints.filter(
    ({ level, mile }) =>
      level === "no_travel" && mile >= stretch.from.mile && mile <= stretch.to.mile,
  );
  const [from, to] = [stretch.from, stretch.to].map(({ mile }) =>
    Math.round(mile).toLocaleString("en-US"),
  );
  const where = from === to ? `Around mile ${from}` : `From mile ${from} to mile ${to}`;
  return `${where}, ${causes(inside)}. You'd be there ${when(stretch, trip)}.`;
}

function causes(checkpoints: Checkpoint[]): string {
  const windy = checkpoints.filter((checkpoint) => isCause(checkpoint, "wind"));
  const byLoad = windy.some(({ reason }) => reason.includes("with a Load over"));
  const parts = [
    windy.length > 0 &&
      `the wind is too strong for ${byLoad ? "your load" : "any truck"}`,
    checkpoints.some((c) => isCause(c, "rain")) && "the rain is too heavy",
    checkpoints.some((c) => isCause(c, "snow")) && "the snow is too heavy",
  ].filter((part) => part !== false);
  return list.format(parts.length > 0 ? parts : ["the weather is too dangerous"]);
}

/** A Checkpoint's reason starts with the hazard that decided its level. */
function isCause({ reason }: Checkpoint, hazard: Hazard): boolean {
  return reason.toLowerCase().startsWith(hazard);
}

function when({ from, to }: Stretch, { departure, origin }: Trip): string {
  const start = clock(from.time, from.time_zone);
  const end = clock(to.time, to.time_zone);
  // A weekday alone could mean two different days on a long trip.
  const far = Date.parse(to.time) - Date.parse(departure) > 5 * DAY_MS;
  const day = (at: typeof start) => (far ? `${at.weekday}, ${at.date}` : at.weekday);
  // Named only where the driver's clock isn't the one they left with.
  const zoned =
    start.zone !== end.zone || start.zone !== clock(from.time, origin.time_zone).zone;
  const time = (at: typeof start) => (zoned ? `${at.time} ${at.zone}` : at.time);

  if (start.date !== end.date) {
    return `from about ${day(start)} ${time(start)} to ${day(end)} ${time(end)}`;
  }
  if (start.time === end.time && start.zone === end.zone) {
    return `${day(start)} at about ${time(start)}`;
  }
  // "10:33 to 11:13 AM" when both are in the same half of the day.
  const same = start.time.slice(-2) === end.time.slice(-2) && start.zone === end.zone;
  const first = same ? start.time.slice(0, -3) : time(start);
  return `${day(start)} from about ${first} to ${time(end)}`;
}

function clock(utc: string, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "long",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).formatToParts(new Date(utc));
  const part = (type: string) => parts.find((found) => found.type === type)?.value;
  return {
    weekday: part("weekday"),
    date: `${part("month")} ${part("day")}`,
    time: `${part("hour")}:${part("minute")} ${part("dayPeriod")}`,
    zone: part("timeZoneName"),
  };
}
