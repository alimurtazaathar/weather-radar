import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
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

// Far from every tested zone, so a time shown in the browser's zone fails.
test.use({ timezoneId: "Asia/Tokyo", locale: "en-US" });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime("2027-01-01T14:00:00Z");
  await page.route("**/api/v1/health", (route) =>
    route.fulfill({ json: { status: "ok", database: "up" } }),
  );
  await page.route("**/api/v1/places?*", (route) => {
    const query = new URL(route.request().url()).searchParams.get("q") ?? "";
    const places = "dallas".startsWith(query.toLowerCase()) ? [DALLAS] : houston.places;
    return route.fulfill({ json: { places } });
  });
  await page.goto("/");
});

async function choosePlace(page: Page, field: string, text: string, name: string) {
  await page.getByRole("combobox", { name: field }).pressSequentially(text);
  await page.getByRole("option", { name, exact: true }).click();
}

async function fillTrip(page: Page) {
  await choosePlace(page, "Origin", "dallas", "Dallas, TX");
  await choosePlace(page, "Destination", "houst", "Houston, TX");
  await page.getByLabel("Load (lb)").fill("40,000");
}

test("plans a trip and highlights a route from its card or the map", async ({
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
  const cards = page
    .getByRole("region", { name: "Route Options" })
    .getByRole("button", { name: "Route" });
  await expect(cards).toHaveCount(3);
  await expect(page.getByText("Finding truck routes")).toHaveCount(0);
  await expect(cards.nth(0)).toContainText("3 h 27 min driving · 238 mi");
  await expect(cards.nth(0)).toContainText("No Rest Stops");
  await expect(cards.nth(0)).toContainText("Arrives Fri, Jan 1, 12:26 PM CST");
  await expect(cards.nth(1)).not.toContainText("Long Detour");
  await expect(cards.nth(2)).toContainText("Long Detour");
  expect(sent).toEqual({
    origin: { lat: 32.7763, lon: -96.7969 },
    destination: { lat: 29.760803, lon: -95.369506 },
    departure: "2027-01-01T08:00",
    load_lb: 40000,
    empty_weight_lb: 35000,
    checkpoint_interval_miles: 25,
    rest_stops: true,
  });

  const markers = page.getByRole("region", { name: "Map" }).getByRole("button", {
    name: /^Route \d$/,
  });
  await expect(markers).toHaveCount(3);
  await cards.nth(1).click();
  await expect(markers.nth(1)).toHaveAttribute("aria-pressed", "true");
  await markers.nth(2).click();
  await expect(cards.nth(2)).toHaveAttribute("aria-pressed", "true");
  await expect(cards.nth(1)).toHaveAttribute("aria-pressed", "false");
});

test("recommends a route and shows miles at each Risk Level", async ({ page }) => {
  await page.route("**/api/v1/trips", (route) => route.fulfill({ json: trip }));
  await fillTrip(page);
  await page.getByRole("button", { name: "Find routes" }).click();

  const cards = page
    .getByRole("region", { name: "Route Options" })
    .getByRole("button", { name: "Route" });
  await expect(cards.nth(2)).toContainText("Recommended");
  await expect(cards.nth(2)).toContainText(
    "25.0 fewer Severe or Unknown miles than the next-best route; 1 h 48 min longer than the fastest",
  );
  await expect(page.getByText("Recommended")).toHaveCount(1);
  await expect(page.getByText("Safest choice: Route 3")).toBeVisible();
  await expect(cards.nth(0)).toContainText(
    /Low\s*113 mi\s*Moderate\s*26 mi\s*High\s*50 mi\s*Severe\s*0 mi\s*No Travel\s*50 mi/,
  );
  await expect(cards.nth(0)).toContainText(
    "No Travel: miles 113 to 163, Fri, Jan 1, 10:33 AM CST to Fri, Jan 1, 11:13 AM CST",
  );
  await expect(cards.nth(1)).toContainText(/Unknown\s*50 mi/);

  const legend = page.getByRole("list", { name: "Overall risk levels" });
  await expect(legend.getByRole("listitem")).toHaveText([
    "Low",
    "Moderate",
    "High",
    "Severe",
    "No Travel",
    "Unknown",
  ]);
  await expect(page.getByText("Weather data by Open-Meteo.com")).toBeVisible();
});

test("opens a Checkpoint with its forecast and the reason for its level", async ({
  page,
}) => {
  await page.route("**/api/v1/trips", (route) => route.fulfill({ json: trip }));
  await fillTrip(page);
  await page.getByRole("button", { name: "Find routes" }).click();
  await page.getByRole("heading", { name: "Route 1" }).click();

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

  await page.getByRole("heading", { name: "Route 2" }).click();
  const missing = page
    .getByRole("list", { name: "Checkpoints on Route 2" })
    .getByRole("listitem")
    .filter({ hasText: "Mile 100" });
  await missing.getByRole("button").click();
  await expect(missing).toContainText("Forecast unavailable");
  await expect(missing).toContainText(/Wind\s*Unknown/);
});

test("shows Rest Stops on the card, in the route's list and on the map", async ({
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
  await page.route("**/api/v1/trips", (route) =>
    route.fulfill({ json: { ...trip, options: [resting, ...others] } }),
  );
  await fillTrip(page);
  await page.getByRole("button", { name: "Find routes" }).click();

  await expect(page.getByText("assume a rested solo driver")).toContainText(
    "Not legal advice",
  );
  const card = page.getByRole("button", { name: /^Route 1.*12 h driving/ });
  await expect(card).toContainText("10 h 30 min resting · 2 Rest Stops");
  await card.click();

  const rows = page
    .getByRole("list", { name: "Checkpoints on Route 1" })
    .getByRole("listitem");
  await expect(rows).toHaveCount(13);
  await expect(rows.nth(4)).toContainText("Mile 100");
  await expect(rows.nth(5)).toContainText("Rest Stop, 30 min · Mile 110");
  await expect(rows.nth(5)).toContainText(
    "Fri, Jan 1, 5:00 PM CST to Fri, Jan 1, 5:30 PM CST",
  );
  await expect(rows.nth(5)).toContainText(
    "30 minutes off after 8 hours of driving (49 CFR 395.3(a)(3)(ii))",
  );
  await expect(rows.nth(8)).toContainText("Rest Stop, 10 h · Mile 150");
  await expect(
    page.getByRole("img", { name: "Rest Stop on Route 1, 10 h at mile 150" }),
  ).toBeVisible();

  await page.getByRole("heading", { name: "Route 2" }).click();
  await expect(page.getByRole("img", { name: /^Rest Stop/ })).toHaveCount(0);
});

test("warns against departing when every route has No Travel miles", async ({
  page,
}) => {
  const [first] = trip.options;
  await page.route("**/api/v1/trips", (route) =>
    route.fulfill({
      json: {
        ...trip,
        options: [first, { ...first, id: 2 }, { ...first, id: 3 }],
        recommendation: {
          option_id: 2,
          safe_to_depart: false,
          reason: "12.5 fewer No Travel miles than the next-best route",
        },
      },
    }),
  );
  await fillTrip(page);
  await page.getByRole("button", { name: "Find routes" }).click();

  const warning = page.getByRole("alert").filter({ hasText: "Don't depart" });
  await expect(warning).toContainText("Route 2 is the least dangerous");
  await expect(warning).toContainText("Miles 113 to 163");
  await expect(warning).toContainText("10:33 AM CST");
  await expect(warning).toContainText("49 CFR 392.14");
  await expect(page.getByText("Recommended")).toHaveCount(0);
  await expect(page.getByText("Least dangerous", { exact: true })).toHaveCount(1);
});

test("sends edited trip details", async ({ page }) => {
  await page.route("**/api/v1/trips", (route) => route.fulfill({ json: trip }));
  await fillTrip(page);
  await page.getByLabel("Departure").fill("2027-01-03T06:30");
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

  await expect(page.getByRole("heading", { name: "Route 3" })).toBeVisible();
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
  await page.route("**/api/v1/trips", (route) => route.fulfill({ json: trip }));
  await page.getByRole("combobox", { name: "Origin" }).fill("dallas");
  await expect(page.getByText(limited)).toBeVisible();

  failing = false;
  await choosePlace(page, "Destination", "houst", "Houston, TX");
  await page.getByLabel("Load (lb)").fill("40,000");
  await page.getByRole("button", { name: "Search again" }).click();
  await page.getByRole("option", { name: "Dallas, TX" }).click();
  await page.getByRole("button", { name: "Find routes" }).click();

  await expect(page.getByRole("heading", { name: "Route 1" })).toBeVisible();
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
  await page.route("**/api/v1/trips", (route) =>
    route.fulfill({ json: { ...trip, options: trip.options.slice(0, 2) } }),
  );
  await fillTrip(page);
  await page.getByRole("button", { name: "Find routes" }).click();

  await expect(page.getByText("Only 2 distinct routes found")).toBeVisible();
});

test("labels generated routes", async ({ page }) => {
  const options = trip.options.map((option) => ({
    ...option,
    generated: option.id === 3,
  }));
  await page.route("**/api/v1/trips", (route) =>
    route.fulfill({ json: { ...trip, options } }),
  );
  await fillTrip(page);
  await page.getByRole("button", { name: "Find routes" }).click();

  await expect(page.getByRole("button", { name: /^Route 3.*Generated/ })).toBeVisible();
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
