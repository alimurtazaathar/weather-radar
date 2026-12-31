import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import houston from "./samples/places-houston.json" with { type: "json" };
import trip from "./samples/trip-dallas-houston.json" with { type: "json" };

test.use({
  timezoneId: "Asia/Tokyo",
  locale: "en-US",
  // The map jumps to the routes instead of flying, so only time moves the trucks.
  contextOptions: { reducedMotion: "reduce" },
});

async function plan(page: Page, result: unknown = trip) {
  await page.clock.setFixedTime("2027-01-01T14:00:00Z");
  await page.route("**/api/v1/health", (route) =>
    route.fulfill({ json: { status: "ok", database: "up" } }),
  );
  await page.route("**/api/v1/places?*", (route) => route.fulfill({ json: houston }));
  await page.route("**/api/v1/trips", (route) => route.fulfill({ json: result }));
  await page.goto("/");
  for (const field of ["Origin", "Destination"]) {
    await page.getByRole("combobox", { name: field }).pressSequentially("houst");
    await page.getByRole("option", { name: "Houston, TX", exact: true }).click();
  }
  await page.getByLabel("Load (lb)").fill("40,000");
  await page.getByRole("button", { name: "Find routes" }).click();
  await expect(slider(page)).toBeVisible();
}

const slider = (page: Page) =>
  page.getByRole("slider", { name: "Time after departure" });

const truck = (page: Page, route: number) =>
  page.getByRole("img", { name: `Truck on Route ${route}` });

/** Drags to these hours in turn, and calls back at each. */
async function drag(page: Page, hours: number[], visit = async (_: number) => {}) {
  const track = await page.locator(".MuiSlider-root").boundingBox();
  if (!track) throw new Error("No slider");
  const y = track.y + track.height / 2;
  const x = (hour: number) => track.x + (track.width * hour) / 48;
  await page.mouse.move(x(0), y);
  await page.mouse.down();
  for (const hour of hours) {
    await page.mouse.move(x(hour), y, { steps: 5 });
    await visit(hour);
  }
  await page.mouse.up();
}

test("dragging the slider moves the trucks and time without any request", async ({
  page,
}) => {
  await plan(page);
  const bar = page.getByRole("region", { name: "Weather over time" });
  await expect(bar).toContainText("Fri, Jan 1, 9:00 AM CST");
  await expect(bar).toContainText("Forecast cells up to 35 mi wide");
  await expect(slider(page)).toHaveAttribute("aria-valuemax", String(48 * 60));
  const start = await truck(page, 1).boundingBox();
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));

  await drag(page, [1.5, 48, 24]);

  await expect(bar).toContainText("Sat, Jan 2, 9:00 AM CST");
  const end = await truck(page, 1).boundingBox();
  // Houston is south of Dallas, and every truck is there by now.
  expect(end?.y).toBeGreaterThan((start?.y ?? 0) + 50);
  expect(requests).toEqual([]);
});

test("the keyboard moves the slider", async ({ page }) => {
  await plan(page);
  await slider(page).focus();

  await page.keyboard.press("ArrowRight");
  await expect(slider(page)).toHaveAttribute("aria-valuetext", /9:10 AM CST/);
  await page.keyboard.press("PageUp");
  await expect(slider(page)).toHaveAttribute("aria-valuetext", /12:10 PM CST/);
  await page.keyboard.press("End");
  await expect(slider(page)).toHaveAttribute("aria-valuetext", /Sun, Jan 3, 9:00 AM/);
});

test("a truck stands still during a Rest Stop", async ({ page }) => {
  const [first, ...others] = trip.options;
  if (!first) throw new Error("The sample has no routes");
  // It stops at point 80 for 10 hours: the point is there twice.
  const stop = 80;
  const rest = 10 * 3600;
  const resting = {
    ...first,
    shape: first.shape.toSpliced(stop, 0, first.shape[stop] ?? []),
    shape_seconds: first.shape_seconds
      .map((seconds, index) => (index < stop ? seconds : seconds + rest))
      .toSpliced(stop, 0, first.shape_seconds[stop] ?? 0),
  };
  await plan(page, { ...trip, options: [resting, ...others] });

  const places: (number | undefined)[] = [];
  await drag(page, [1, 4, 8, 24], async () => {
    // Moved on the next frame.
    await page.waitForTimeout(100);
    places.push((await truck(page, 1).boundingBox())?.y);
  });

  const [before, early, late, after] = places.map(Number);
  expect(early).toBeGreaterThan(before ?? 0);
  expect(late).toBe(early);
  expect(after).toBeGreaterThan(late ?? 0);
});

test("switches between overall risk, wind, rain and snow", async ({
  page,
  isMobile,
}) => {
  await plan(page);
  const shown = page.getByRole("group", { name: "Weather shown" });
  const map = page.getByRole("region", { name: "Map" }).locator("canvas");
  const legend = (name: string) => page.getByRole("list", { name: `${name} levels` });
  await expect(shown.getByRole("button", { pressed: true })).toHaveText("Overall risk");
  await expect(legend("Overall risk")).toBeVisible();

  const pictures: Record<string, string> = {};
  for (const name of ["Wind", "Rain", "Snow"]) {
    await shown.getByRole("button", { name }).click();
    await expect(legend(name)).toBeVisible();
    await page.waitForTimeout(100);
    pictures[name] = (await map.screenshot()).toString("base64");
  }

  expect(pictures.Wind).not.toEqual(pictures.Rain);
  // All are Low in both, except one Unknown cell.
  expect(pictures.Snow).not.toEqual(pictures.Rain);
  if (isMobile) return;
  await shown.getByRole("button", { name: "Wind" }).click();
  await expect(legend("Wind").getByRole("listitem")).toHaveText([
    "Lowbelow 25 mph",
    "Moderatefrom 25 mph",
    "Highfrom 35 mph",
    "Severenot with this Load",
    "No Travelfrom 45 mph",
    "Unknown",
  ]);
});
