import type { Page } from "@playwright/test";
import {
  answerTrips,
  choosePlace,
  expect,
  FAR_AWAY,
  openPage,
  openPanel,
  routeLabel,
  selectRoute,
  test,
} from "./fixtures";
import houston from "./samples/places-houston.json" with { type: "json" };
import trip from "./samples/trip-dallas-houston.json" with { type: "json" };

const DALLAS = {
  id: "dallas",
  name: "Dallas, TX",
  lat: 32.7763,
  lon: -96.7969,
  time_zone: "America/Chicago",
};
const FAILED = {
  error: { code: "service_unavailable", message: "Truck routing is down.", fields: {} },
};

test.use(FAR_AWAY);

test.beforeEach(async ({ page }) => {
  await openPage(page);
  // Later routes win, so this also finds Dallas.
  await page.route("**/api/v1/places?*", (route) => {
    const query = new URL(route.request().url()).searchParams.get("q") ?? "";
    const places = "dallas".startsWith(query.toLowerCase()) ? [DALLAS] : houston.places;
    return route.fulfill({ json: { places } });
  });
});

async function fillTrip(page: Page) {
  await choosePlace(page, "Origin", "dallas", "Dallas, TX");
  await choosePlace(page, "Destination", "houst", "Houston, TX");
  await page.getByLabel("Load (lb)").fill("40,000");
}

const headline = (page: Page) => page.getByRole("heading", { level: 1 });
const recommendation = (page: Page) =>
  page.getByRole("region", { name: "Recommendation" });

test("plans a trip and highlights a route from the table or the map", async ({
  page,
}) => {
  let sent: unknown;
  await page.route("**/api/v1/trips", async (route) => {
    sent = route.request().postDataJSON();
    await new Promise((resolve) => setTimeout(resolve, 300));
    await route.fulfill({ json: trip });
  });
  await fillTrip(page);
  await expect(page.getByLabel("Departure")).toHaveValue("2027-01-01T08:00");
  await expect(page.getByText("Central Standard Time at the origin")).toBeVisible();

  await page.getByRole("button", { name: "Find routes" }).click();

  await expect(page.getByText("Finding truck routes")).toBeVisible();
  await expect(headline(page)).toHaveText("Take Route 3");
  await expect(page.getByText("Finding truck routes")).toBeHidden();
  await expect(recommendation(page)).toContainText("Dallas, TX to Houston, TX");
  await expect(recommendation(page)).toContainText("Friday 9:00 AM, 40,000 lb");
  await expect(recommendation(page)).toContainText("5 h 15 min, 303 mi");
  await expect(recommendation(page)).toContainText("No Rest Stops needed.");
  expect(sent).toEqual({
    origin: { lat: 32.7763, lon: -96.7969 },
    destination: { lat: 29.760803, lon: -95.369506 },
    departure: "2027-01-01T08:00",
    load_lb: 40000,
    empty_weight_lb: 35000,
    checkpoint_interval_miles: 25,
    rest_stops: true,
  });

  await expect(routeLabel(page, 1)).toHaveAccessibleName("Route 1, 3 h 27 min, Danger");
  await expect(routeLabel(page, 2)).toHaveAccessibleName("Route 2, 4 h 28 min");
  await expect(routeLabel(page, 3)).toHaveAccessibleName("Route 3, 5 h 15 min, Safest");
  await selectRoute(page, 2);
  await expect(routeLabel(page, 2)).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await routeLabel(page, 1).click();
  await expect(routeLabel(page, 1)).toHaveAttribute("aria-pressed", "true");
  await expect(routeLabel(page, 2)).toHaveAttribute("aria-pressed", "false");
  await expect(headline(page)).toHaveText("Route 1");
  await expect(recommendation(page)).toContainText(
    "We recommend Route 3, not this one.",
  );
  await expect(recommendation(page)).toContainText(
    "From mile 113 to mile 163, the wind is too strong for your load. You'd be there Friday from about 10:33 to 11:13 AM.",
  );

  await routeLabel(page, 1).click();
  await expect(headline(page)).toHaveText("Take Route 3");
});

test("recommends a route and shows miles at each Risk Level", async ({ page }) => {
  await answerTrips(page);
  await fillTrip(page);
  await page.getByRole("button", { name: "Find routes" }).click();

  await expect(headline(page)).toHaveText("Take Route 3");
  await expect(recommendation(page)).toContainText(
    "Avoids 50 miles of dangerous wind on Route 1. 1 h 48 min longer than the fastest, and 25 miles have no forecast.",
  );

  await openPanel(page, "Why");
  const why = page.getByRole("region", { name: "Why Route 3" });
  await expect(why.getByRole("list").getByRole("listitem")).toHaveText([
    "No Travel0 mi",
    "Severe0 mi",
    "High0 mi",
    "Moderate116 mi",
    "Low163 mi",
    "Unknown25 mi",
  ]);
  await expect(why).toContainText("Arrives Fri, Jan 1, 2:14 PM CST");
  await expect(why).toContainText(
    "25.0 fewer Severe or Unknown miles than the next-best route",
  );
  await expect(why).toContainText("Don't drive this stretch. From mile 113");

  // Only one is open at a time.
  await openPanel(page, "Compare");
  await expect(why).toBeHidden();
  const all = page.getByRole("region", { name: "All 3 routes" });
  const row = (name: string) => all.getByRole("row", { name });
  await expect(all.getByRole("columnheader")).toHaveText([
    "1Danger",
    "2",
    "3SafestLong Detour",
  ]);
  await expect(row("Total time").getByRole("cell")).toHaveText([
    "3 h 27 min",
    "4 h 28 min",
    "5 h 15 min",
  ]);
  await expect(row("Arrives").getByRole("cell").first()).toHaveText("Fri 12:26 PM");
  for (const [level, miles] of [
    ["No Travel", "50 mi"],
    ["Severe", "0 mi"],
    ["High", "50 mi"],
    ["Moderate", "26 mi"],
    ["Low", "113 mi"],
  ] as const) {
    await expect(row(level).getByRole("cell").first()).toHaveText(miles);
  }
  await expect(row("Unknown").getByRole("cell").nth(1)).toHaveText("50 mi");

  await openPanel(page, "Weather");
  const legend = page.getByRole("list", { name: "Overall levels" });
  await expect(legend.getByRole("listitem")).toHaveText([
    "No Travel",
    "Severe",
    "High",
    "Moderate",
    "Low",
    "Unknownno forecast",
  ]);
  await expect(page.getByText("Weather data by Open-Meteo.com")).toBeVisible();
  await expect(page.getByText("Estimates, not legal advice")).toBeVisible();
});

test("opens a Checkpoint with its forecast and the reason for its level", async ({
  page,
}) => {
  await answerTrips(page);
  await fillTrip(page);
  await page.getByRole("button", { name: "Find routes" }).click();
  await selectRoute(page, 1);
  await openPanel(page, "Checkpoints");

  const checkpoints = page.getByRole("list", { name: "Checkpoints on Route 1" });
  await expect(checkpoints.getByRole("listitem")).toHaveCount(11);
  const stormy = checkpoints.getByRole("listitem").filter({ hasText: "Mile 125" });
  await stormy.getByRole("button").click();

  await expect(stormy.getByRole("button")).toHaveAttribute("aria-expanded", "true");
  await expect(stormy).toContainText("Fri, Jan 1, 10:43 AM CST");
  await expect(stormy).toContainText("No Travel");
  await expect(stormy).toContainText(
    "Wind of 45 mph or more with a Load over 30,000 lb",
  );
  await expect(stormy).toContainText(/Wind\s*47\.2 mph/);
  await expect(stormy).toContainText(/Gusts\s*61\.5 mph/);
  await expect(stormy).toContainText(/Rain\s*0 in\/hr/);
  await expect(stormy).toContainText(/Snow\s*0 in\/hr/);
  await expect(stormy).toContainText("Dangerous gusts");

  // Only one is open at a time.
  await checkpoints.getByRole("button", { name: "Mile 100" }).click();
  await expect(stormy.getByRole("button")).toHaveAttribute("aria-expanded", "false");

  await selectRoute(page, 2);
  await openPanel(page, "Checkpoints");
  const missing = page
    .getByRole("list", { name: "Checkpoints on Route 2" })
    .getByRole("listitem")
    .filter({ hasText: "Mile 100" });
  await missing.getByRole("button").click();
  await expect(missing).toContainText("Forecast unavailable");
  await expect(missing).toContainText(/Wind\s*Unknown/);
});

test("shows Rest Stops on the sign, in the route's list and on the map", async ({
  page,
}) => {
  const [first, ...others] = trip.options;
  const rest_stops = [
    {
      mile: 110,
      lat: 31.4,
      lon: -96.2,
      start: "2027-01-01T23:00:00Z",
      end: "2027-01-01T23:30:00Z",
      duration_seconds: 1800,
      time_zone: "America/Chicago",
      reason: "30 minutes off after 8 hours of driving",
      rule: "49 CFR 395.3(a)(3)(ii)",
    },
    {
      mile: 150,
      lat: 30.9,
      lon: -95.9,
      start: "2027-01-02T02:30:00Z",
      end: "2027-01-02T12:30:00Z",
      duration_seconds: 36000,
      time_zone: "America/Chicago",
      reason: "10 hours off after 11 hours of driving",
      rule: "49 CFR 395.3(a)(3)(i)",
    },
  ];
  const resting = { ...first, driving_seconds: 43200, rest_seconds: 37800, rest_stops };
  await answerTrips(page, { ...trip, options: [resting, ...others] });
  await fillTrip(page);
  await page.getByRole("button", { name: "Find routes" }).click();

  await selectRoute(page, 1);
  await openPanel(page, "Why");
  const why = page.getByRole("region", { name: "Why not Route 1" });
  await expect(why).toContainText("assume a rested solo driver");
  await expect(why).toContainText("Not legal advice");
  await expect(why).toContainText("12 h driving");
  await expect(why).toContainText("Includes 2 Rest Stops, 10 h 30 min in all.");
  await expect(routeLabel(page, 1)).toHaveAccessibleName(/22 h 30 min/);
  await openPanel(page, "Checkpoints");

  const rows = page
    .getByRole("list", { name: "Checkpoints on Route 1" })
    .getByRole("listitem");
  await expect(rows).toHaveCount(13);
  await expect(rows.nth(4)).toContainText("Mile 100");
  await expect(rows.nth(5)).toContainText("Rest Stop, 30 min, Mile 110");
  await expect(rows.nth(5)).toContainText(
    "Fri, Jan 1, 5:00 PM CST to Fri, Jan 1, 5:30 PM CST",
  );
  await expect(rows.nth(5)).toContainText(
    "30 minutes off after 8 hours of driving (49 CFR 395.3(a)(3)(ii))",
  );
  await expect(rows.nth(8)).toContainText("Rest Stop, 10 h, Mile 150");
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("img", { name: "Rest Stop on Route 1, 10 h at mile 150" }),
  ).toBeVisible();

  await selectRoute(page, 2);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("img", { name: /^Rest Stop/ })).toHaveCount(0);
});

test("warns against driving when every route has No Travel miles", async ({ page }) => {
  const [first] = trip.options;
  await answerTrips(page, {
    ...trip,
    options: [first, { ...first, id: 2 }, { ...first, id: 3 }],
    recommendation: {
      option_id: 2,
      safe_to_depart: false,
      reason: "12.5 fewer No Travel miles than the next-best route",
    },
  });
  await fillTrip(page);
  await page.getByRole("button", { name: "Find routes" }).click();

  await expect(headline(page)).toHaveText("Don't drive now");
  await expect(recommendation(page)).toContainText("Route 2 is the least dangerous");
  await expect(routeLabel(page, 1)).toHaveAccessibleName(/Danger$/);
  await expect(routeLabel(page, 2)).toHaveAccessibleName(/Least dangerous$/);
  await openPanel(page, "Why");
  const why = page.getByRole("region", { name: "Why Route 2" });
  await expect(why).toContainText("From mile 113 to mile 163");
  await expect(why).toContainText("10:33 to 11:13 AM");
  await expect(why).toContainText("49 CFR 392.14");

  await page.keyboard.press("Escape");
  await selectRoute(page, 1);
  await page.keyboard.press("Escape");
  await expect(headline(page)).toHaveText("Don't drive now");
  await expect(page.getByText(/^(Safest|Take Route)/)).toHaveCount(0);
});

test("sends edited trip details", async ({ page }) => {
  await answerTrips(page);
  await fillTrip(page);
  await page.getByLabel("Departure").fill("2027-01-03T06:30");
  await page.getByRole("button", { name: "More options" }).click();
  await page.getByLabel("Empty truck (lb)").fill("33000");
  await page.getByRole("button", { name: "50 mi" }).click();
  await page.getByRole("switch", { name: "Rest Stops" }).click();

  const request = page.waitForRequest("**/api/v1/trips");
  await page.getByRole("button", { name: "Find routes" }).click();

  expect((await request).postDataJSON()).toMatchObject({
    departure: "2027-01-03T06:30",
    empty_weight_lb: 33000,
    checkpoint_interval_miles: 50,
    rest_stops: false,
  });
  await expect(recommendation(page)).toContainText("Rest Stops aren't included.");
  await openPanel(page, "Why");
  await expect(page.getByText("nonstop driving")).toContainText("Not legal advice");
});

test("explains missing and rejected fields next to them", async ({ page }) => {
  await page.route("**/api/v1/trips", (route) =>
    route.fulfill({
      status: 400,
      json: {
        error: {
          code: "invalid_input",
          message: "Some fields need correcting.",
          fields: { load_lb: ["Total weight is 85,000 lb with the empty truck."] },
        },
      },
    }),
  );
  const find = page.getByRole("button", { name: "Find routes" });
  await find.click();
  await expect(page.getByLabel("Origin")).toHaveAccessibleDescription(
    "Choose a place from the list.",
  );

  await fillTrip(page);
  await find.click();

  const load = page.getByLabel("Load (lb)");
  await expect(load).toHaveAccessibleDescription(/Total weight is 85,000 lb/);
  await load.fill("45000");
  await expect(load).toHaveAccessibleDescription("Cargo only");
});

test("offers a retry when routing fails", async ({ page }) => {
  let failing = true;
  await page.route("**/api/v1/trips", (route) =>
    failing
      ? route.fulfill({ status: 503, json: FAILED })
      : route.fulfill({ json: trip }),
  );
  await fillTrip(page);
  await page.getByRole("button", { name: "Find routes" }).click();
  await expect(page.getByRole("alert")).toContainText("Truck routing is down.");

  failing = false;
  await page.getByRole("button", { name: "Retry" }).click();

  await expect(headline(page)).toHaveText("Take Route 3");
  await expect(page.getByText("Truck routing is down.")).toHaveCount(0);
});

test("offers another search when suggestions fail", async ({ page }) => {
  await page.route(
    "**/api/v1/places?*",
    (route) => route.fulfill({ status: 503, json: FAILED }),
    { times: 1 },
  );
  await page.getByRole("combobox", { name: "Origin" }).fill("dallas");

  await page.getByRole("button", { name: "Search again" }).click();

  await expect(page.getByRole("option", { name: "Dallas, TX" })).toBeVisible();
});

test("a failed search leaves the rest of the form usable", async ({ page }) => {
  const limited = "Too many requests. Try again in 40 seconds.";
  let failing = true;
  await page.route("**/api/v1/places?*", (route) =>
    failing
      ? route.fulfill({
          status: 429,
          json: { error: { code: "rate_limited", message: limited, fields: {} } },
        })
      : route.fallback(),
  );
  await answerTrips(page);
  await page.getByRole("combobox", { name: "Origin" }).fill("dallas");
  await expect(page.getByText(limited)).toBeVisible();

  failing = false;
  await choosePlace(page, "Destination", "houst", "Houston, TX");
  await page.getByLabel("Load (lb)").fill("40,000");
  await page.getByRole("button", { name: "Search again" }).click();
  await page.getByRole("option", { name: "Dallas, TX" }).click();
  await page.getByRole("button", { name: "Find routes" }).click();

  await expect(headline(page)).toHaveText("Take Route 3");
});

test("changing a chosen place's text drops the choice", async ({ page }) => {
  await fillTrip(page);
  await page.getByRole("combobox", { name: "Origin" }).fill("Dallas");
  await expect(page.getByLabel("Origin")).toHaveValue("Dallas");
  await page.getByRole("button", { name: "Find routes" }).click();

  await expect(page.getByLabel("Origin")).toHaveAccessibleDescription(
    "Choose a place from the list.",
  );
});

test("says how many routes were found when fewer than three exist", async ({
  page,
}) => {
  await answerTrips(page, { ...trip, options: trip.options.slice(1) });
  await fillTrip(page);
  await page.getByRole("button", { name: "Find routes" }).click();

  await openPanel(page, "Compare");
  await expect(page.getByText("Only 2 distinct routes found")).toBeVisible();
});

test("shows a trip with one route", async ({ page }) => {
  await answerTrips(page, { ...trip, options: trip.options.slice(2) });
  await fillTrip(page);
  await page.getByRole("button", { name: "Find routes" }).click();

  await expect(headline(page)).toHaveText("Take Route 3");
  await expect(recommendation(page)).toContainText("It's the only route found.");
  await expect(page.getByRole("button", { name: /^Compare/ })).toHaveCount(0);
  await openPanel(page, "Why");
  await expect(page.getByText("The other route")).toHaveCount(0);
});

test("editing keeps the trip's values, and Escape goes back to the results", async ({
  page,
}) => {
  await answerTrips(page);
  await fillTrip(page);
  await page.getByRole("button", { name: "Find routes" }).click();
  await page.getByRole("button", { name: "Edit" }).click();

  await expect(page.getByLabel("Origin")).toHaveValue("Dallas, TX");
  await expect(page.getByLabel("Load (lb)")).toHaveValue("40,000");
  await expect(routeLabel(page, 3)).toBeHidden();
  await page.keyboard.press("Escape");

  await expect(headline(page)).toHaveText("Take Route 3");
  await expect(page.getByLabel("Origin")).toBeHidden();
  await expect(routeLabel(page, 3)).toBeVisible();
});

test("opens the other options when one of them needs correcting", async ({ page }) => {
  await fillTrip(page);
  await page.getByRole("button", { name: "More options" }).click();
  await page.getByLabel("Empty truck (lb)").fill("");
  await page.getByRole("button", { name: "Fewer options" }).click();
  await page.getByRole("button", { name: "Find routes" }).click();

  await expect(page.getByLabel("Empty truck (lb)")).toBeFocused();
});

test("labels generated routes", async ({ page }) => {
  const options = trip.options.map((option) => ({
    ...option,
    generated: option.id === 3,
  }));
  await answerTrips(page, { ...trip, options });
  await fillTrip(page);
  await page.getByRole("button", { name: "Find routes" }).click();

  await openPanel(page, "Compare");
  await expect(page.getByRole("columnheader").nth(2)).toContainText("Generated");
  await expect(page.getByText("Generated")).toHaveCount(1);
});

test("searches once after typing stops", async ({ page }) => {
  const searches: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.endsWith("/places"))
      searches.push(url.searchParams.get("q") ?? "");
  });
  await page
    .getByRole("combobox", { name: "Origin" })
    .pressSequentially("dallas", { delay: 40 });
  await page.getByRole("option", { name: "Dallas, TX" }).click();
  await page.waitForTimeout(500);

  expect(searches).toEqual(["dallas"]);
});

test("keeps the connection in use while a trip is planned", async ({ page }) => {
  let sent = 0;
  await page.route("**/favicon.svg", (route) => {
    sent += 1;
    return route.fulfill({ body: "" });
  });
  let answer = () => {};
  const answered = new Promise<void>((resolve) => {
    answer = resolve;
  });
  await page.route("**/api/v1/trips", async (route) => {
    await answered;
    await route.fulfill({ json: trip });
  });

  await fillTrip(page);
  await page.getByRole("button", { name: "Find routes" }).click();
  await expect.poll(() => sent, { timeout: 10_000 }).toBeGreaterThanOrEqual(2);

  answer();
  await expect(page.getByRole("progressbar")).toBeHidden();
  const whenPlanned = sent;
  await page.waitForTimeout(3500);
  expect(sent).toBe(whenPlanned);
});
