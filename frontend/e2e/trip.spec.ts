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
  await expect(cards.nth(0)).toContainText("3 h 27 min · 238 mi");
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
  await expect(page.getByRole("alert")).toHaveCount(0);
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
