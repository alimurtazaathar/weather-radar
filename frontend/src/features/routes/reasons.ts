// What the page says about routes, worked out from the plan in plain words.
import type { RouteOption, TripPlan } from "../../api/trips";
import { formatDuration } from "../../format";
import { dangerHazards, list } from "./dangerText";

export const totalSeconds = (option: RouteOption) =>
  option.driving_seconds + option.rest_seconds;

const isDangerous = ({ no_travel }: RouteOption) => no_travel.length > 0;

export function recommended({ options, recommendation }: TripPlan): RouteOption {
  const best = options.find(({ id }) => id === recommendation.option_id);
  if (!best) throw new Error("The recommended route is missing.");
  return best;
}

/** A word or two for a route's label on the map. */
export function verdict(option: RouteOption, plan: TripPlan): string | null {
  const best = option.id === plan.recommendation.option_id;
  if (best && !plan.recommendation.safe_to_depart) return "Least dangerous";
  if (isDangerous(option)) return "Danger";
  const others = plan.options.filter((other) => other !== option);
  if (!best || others.length === 0) return null;
  return equalRisk(others, option) ? "Best" : "Safest";
}

/** Why the recommended route was picked, and what it costs. */
export function recommendationText(plan: TripPlan): string {
  const best = recommended(plan);
  if (plan.recommendation.safe_to_depart) {
    return [whyBest(plan, best), cost(plan, best)].filter(Boolean).join(" ");
  }
  const danger = dangerOn(best);
  const found =
    plan.options.length > 1
      ? `Every route has a stretch you shouldn't drive. ${name(best)} is the least dangerous, and still has ${danger}.`
      : `The only route found has ${danger}.`;
  return `${found} Wait, or try another departure time.`;
}

/** Follows the order in which routes are ranked. */
function whyBest({ options }: TripPlan, best: RouteOption): string {
  const others = options.filter((option) => option !== best);
  if (others.length === 0) return "It's the only route found.";

  const dangerous = others.filter(isDangerous);
  const [first] = dangerous;
  if (first && dangerous.length === 1) {
    return `Avoids ${dangerOn(first)} on ${name(first)}.`;
  }
  if (first) {
    const hazards = [...new Set(dangerous.flatMap(dangerHazards))];
    const ids = dangerous.map(({ id }) => String(id));
    return `Avoids dangerous ${list.format(hazards)} on Routes ${list.format(ids)}.`;
  }

  const equal = equalRisk(others, best);
  if (equal) {
    const faster = minutes(equal) - minutes(best);
    return faster > 0
      ? `Has the same risk as ${name(equal)}, and is ${duration(faster)} faster.`
      : `Has the same risk as ${name(equal)}, and takes the same time.`;
  }
  const fewest = (read: (option: RouteOption) => number) =>
    others.every((option) => read(option) > read(best));
  if (fewest(severeOrUnknown)) {
    return "Has the fewest miles with severe weather or no forecast.";
  }
  if (fewest(high)) return "Has the fewest miles at High risk.";
  return "Has the lowest risk when every mile is compared.";
}

/** Only the time decides between routes with the same risk. */
function equalRisk(others: RouteOption[], best: RouteOption): RouteOption | undefined {
  return others.find((option) =>
    [noTravel, severeOrUnknown, high, averageRisk].every(
      (read) => read(option) === read(best),
    ),
  );
}

const noTravel = ({ risk: { miles } }: RouteOption) => exact(miles.no_travel);
const severeOrUnknown = ({ risk: { miles } }: RouteOption) =>
  exact(miles.severe + miles.unknown);
const high = ({ risk: { miles } }: RouteOption) => exact(miles.high);
const averageRisk = ({ risk }: RouteOption) => exact(risk.average);
/** Without the noise of adding fractions. */
const exact = (value: number) => Math.round(value * 1e6) / 1e6;

function cost({ options }: TripPlan, best: RouteOption): string {
  const others = options.filter((option) => option !== best);
  const extra = minutes(best) - Math.min(...options.map(minutes));
  const { severe, high, unknown } = best.risk.miles;
  const levels = [high > 0 && "High", severe > 0 && "Severe"].filter(Boolean);
  const parts = [
    extra > 0 && `${duration(extra)} longer than the fastest`,
    // Already said where only the time decided.
    extra === 0 &&
      others.length > 0 &&
      !equalRisk(others, best) &&
      "It's also the fastest",
    levels.length > 0 &&
      `${amount(severe + high)} ${isOne(severe + high) ? "is" : "are"} at ${levels.join(" or ")} risk`,
    unknown > 0 && `${amount(unknown)} ${isOne(unknown) ? "has" : "have"} no forecast`,
  ].filter((part) => part !== false);
  if (parts.length === 0) return "";
  const text =
    parts.length > 1
      ? `${parts.slice(0, -1).join(", ")}, and ${parts.at(-1)}`
      : parts[0];
  return `${capitalized(text ?? "")}.`;
}

/** How a route differs from the recommended one: first its time, then its risk. */
export function comparisonText(option: RouteOption, best: RouteOption): string {
  const late = minutes(option) - minutes(best);
  const time =
    late === 0
      ? "Takes the same time"
      : `${duration(Math.abs(late))} ${late < 0 ? "faster" : "longer"}`;
  const [mine, its] = [option.risk.miles, best.risk.miles];
  const worse = [
    more(mine.no_travel, its.no_travel, "you shouldn't drive"),
    more(mine.unknown, its.unknown, "with no forecast"),
    more(mine.high + mine.severe, its.high + its.severe, "at High or Severe risk"),
  ].filter((part) => part !== null);
  if (worse.length === 0) {
    const moderate = more(mine.moderate, its.moderate, "at Moderate risk");
    if (moderate) worse.push(moderate);
  }
  if (worse.length === 0) return `${time}.`;
  return `${time}, ${late < 0 ? "but" : "and"} ${list.format(worse)}.`;
}

function more(mine: number, its: number, what: string): string | null {
  const miles = Math.round(mine - its);
  if (miles <= 0) return null;
  return `${miles.toLocaleString("en-US")}${its > 0 ? " more" : ""} ${miles === 1 ? "mile" : "miles"} ${what}`;
}

export function restStopText(
  { rest_stops, rest_seconds }: RouteOption,
  included: boolean,
): string {
  if (!included) return "Rest Stops aren't included.";
  if (rest_stops.length === 0) return "No Rest Stops needed.";
  const stops =
    rest_stops.length === 1 ? "1 Rest Stop" : `${rest_stops.length} Rest Stops`;
  return `Includes ${stops}, ${formatDuration(rest_seconds)}${rest_stops.length === 1 ? "" : " in all"}.`;
}

/** Whole minutes, so differences match the times shown. */
const minutes = (option: RouteOption) => Math.round(totalSeconds(option) / 60);
/** Stays on one line. */
const duration = (total: number) =>
  formatDuration(total * 60).replaceAll(" ", "\u00a0");
const name = ({ id }: RouteOption) => `Route\u00a0${id}`;
const isOne = (miles: number) => Math.round(miles) <= 1;
const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function amount(miles: number): string {
  if (miles < 0.5) return "under a mile";
  const rounded = Math.round(miles);
  return `${rounded.toLocaleString("en-US")} ${rounded === 1 ? "mile" : "miles"}`;
}

function dangerOn(option: RouteOption): string {
  return `${amount(option.risk.miles.no_travel)} of dangerous ${list.format(dangerHazards(option))}`;
}
