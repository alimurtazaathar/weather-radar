import type { RiskLevel, RouteOption, TripPlan } from "../src/api/trips";
import { dangerText } from "../src/features/routes/dangerText";
import {
  comparisonText,
  recommendationText,
  verdict,
} from "../src/features/routes/reasons";
import { expect, test } from "./fixtures";
import sample from "./samples/trip-dallas-houston.json" with { type: "json" };

const trip = sample as unknown as TripPlan;
const [dangerous, , detour] = trip.options as [RouteOption, RouteOption, RouteOption];
const NO_MILES = { low: 0, moderate: 0, high: 0, severe: 0, no_travel: 0, unknown: 0 };

interface Route {
  id: number;
  hours: number;
  miles?: Partial<Record<RiskLevel | "unknown", number>>;
  average?: number;
  /** Why it has No Travel miles. */
  danger?: string;
}

function route({ id, hours, miles, average = 1, danger }: Route): RouteOption {
  return {
    ...detour,
    id,
    driving_seconds: hours * 3600,
    rest_seconds: 0,
    risk: { ...detour.risk, average, miles: { ...NO_MILES, ...miles } },
    no_travel: danger ? dangerous.no_travel : [],
    checkpoints: danger
      ? dangerous.checkpoints.map((checkpoint) =>
          checkpoint.level === "no_travel"
            ? { ...checkpoint, reason: danger }
            : checkpoint,
        )
      : [],
  };
}

/** The first route is the recommended one. */
function plan(...routes: Route[]): TripPlan {
  return {
    ...trip,
    options: routes.map(route),
    recommendation: {
      option_id: routes[0]?.id ?? 1,
      safe_to_depart: !routes[0]?.danger,
      reason: "",
    },
  };
}

const WIND = "Wind of 45 mph or more with a Load over 30,000 lb";
const RAIN = "Rain above 1.00 in/hr";
const SNOW = "Snow above 0.50 in/hr";

const CASES: [name: string, plan: TripPlan, text: string][] = [
  [
    "another route has dangerous wind",
    trip,
    "Avoids 50 miles of dangerous wind on Route 1. 1 h 48 min longer than the fastest, and 25 miles have no forecast.",
  ],
  [
    "two routes are dangerous for different reasons",
    plan(
      { id: 1, hours: 4 },
      { id: 2, hours: 5, miles: { no_travel: 20 }, danger: RAIN },
      { id: 3, hours: 5, miles: { no_travel: 30 }, danger: SNOW },
    ),
    "Avoids dangerous rain and snow on Routes 2 and 3. It's also the fastest.",
  ],
  [
    "there is one route",
    plan({ id: 1, hours: 4, miles: { high: 12 } }),
    "It's the only route found. 12 miles are at High risk.",
  ],
  [
    "the risk is equal and it is faster",
    plan({ id: 1, hours: 4 }, { id: 2, hours: 5 }),
    "Has the same risk as Route 2, and is 1 h faster.",
  ],
  [
    "it has the fewest miles without a forecast",
    plan(
      { id: 2, hours: 5, miles: { unknown: 1 } },
      { id: 1, hours: 4, miles: { unknown: 40 } },
    ),
    "Has the fewest miles with severe weather or no forecast. 1 h longer than the fastest, and 1 mile has no forecast.",
  ],
  [
    "it has the fewest High miles",
    plan({ id: 1, hours: 4 }, { id: 2, hours: 4, miles: { high: 10 } }),
    "Has the fewest miles at High risk. It's also the fastest.",
  ],
  [
    "only the average risk differs",
    plan({ id: 1, hours: 4, average: 1.1 }, { id: 2, hours: 4, average: 1.2 }),
    "Has the lowest risk when every mile is compared. It's also the fastest.",
  ],
  [
    "every route is dangerous",
    plan(
      { id: 2, hours: 4, miles: { no_travel: 10 }, danger: SNOW },
      { id: 1, hours: 4, miles: { no_travel: 30 }, danger: WIND },
    ),
    "Every route has a stretch you shouldn't drive. Route 2 is the least dangerous, and still has 10 miles of dangerous snow. Wait, or try another departure time.",
  ],
  [
    "the only route is dangerous",
    plan({ id: 1, hours: 4, miles: { no_travel: 0.3 }, danger: RAIN }),
    "The only route found has under a mile of dangerous rain. Wait, or try another departure time.",
  ],
];

const plain = (text: string) => text.replaceAll("\u00a0", " ");

for (const [name, result, text] of CASES) {
  test(`explains the recommendation when ${name}`, () => {
    expect(plain(recommendationText(result))).toBe(text);
  });
}

test("calls the recommended route the safest only when no other is as safe", () => {
  const first = (result: TripPlan) => verdict(result.options[0] as RouteOption, result);

  expect(first(plan({ id: 1, hours: 4 }, { id: 2, hours: 5 }))).toBe("Best");
  expect(
    first(plan({ id: 1, hours: 4 }, { id: 2, hours: 4, miles: { high: 10 } })),
  ).toBe("Safest");
});

test("says what another route costs", () => {
  expect(plain(comparisonText(dangerous, detour))).toBe(
    "1 h 48 min faster, but 50 miles you shouldn't drive and 50 miles at High or Severe risk.",
  );
});

test("names the cause, place and time of a dangerous stretch", () => {
  const [stretch] = dangerous.no_travel;
  if (!stretch) throw new Error("The sample has no dangerous stretch");
  const text = (reason: string) =>
    dangerText(stretch, route({ id: 1, hours: 4, danger: reason }), trip);

  expect(text(WIND)).toBe(
    "From mile 113 to mile 163, the wind is too strong for your load. You'd be there Friday from about 10:33 to 11:13 AM.",
  );
  expect(text("Wind of 60 mph or more")).toContain("too strong for any truck");
  expect(text(RAIN)).toContain("the rain is too heavy");
  expect(text(SNOW)).toContain("the snow is too heavy");
});
