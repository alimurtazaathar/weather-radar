import type { Page } from "@playwright/test";
import {
  answerTrips,
  expect,
  FAR_AWAY,
  findRoutes,
  NO_MOTION,
  openPage,
  openPanel,
  selectRoute,
  test,
  timeSlider,
} from "./fixtures";
import trip from "./samples/trip-dallas-houston.json" with { type: "json" };

test.use({ ...FAR_AWAY, ...NO_MOTION });

async function plan(page: Page, result: unknown = trip) {
  await answerTrips(page, result);
  await openPage(page);
  await findRoutes(page);
  await expect(timeSlider(page)).toBeVisible();
}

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

test("dragging the slider moves the truck and time without any request", async ({
  page,
}) => {
  await plan(page);
  const bar = page.getByRole("region", { name: "Weather over time" });
  await expect(bar).toContainText("Fri 9:00 AM");
  await expect(timeSlider(page)).toHaveAttribute("aria-valuemax", String(48 * 60));
  const start = await truck(page, 3).boundingBox();
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));

  await drag(page, [1.5, 48, 24]);

  await expect(bar).toContainText("Sat 9:00 AM");
  const end = await truck(page, 3).boundingBox();
  // Houston is south of Dallas, and the truck is there by now.
  expect(end?.y).toBeGreaterThan((start?.y ?? 0) + 50);
  expect(requests).toEqual([]);
});

test("the keyboard moves the slider", async ({ page }) => {
  await plan(page);
  await timeSlider(page).focus();

  await page.keyboard.press("ArrowRight");
  await expect(timeSlider(page)).toHaveAttribute("aria-valuetext", /9:10 AM CST/);
  await page.keyboard.press("PageUp");
  await expect(timeSlider(page)).toHaveAttribute("aria-valuetext", /12:10 PM CST/);
  await page.keyboard.press("End");
  await expect(timeSlider(page)).toHaveAttribute(
    "aria-valuetext",
    /Sun, Jan 3, 9:00 AM/,
  );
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

  await selectRoute(page, 1);
  await page.keyboard.press("Escape");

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

test("switches between overall, wind, rain and snow", async ({ page }) => {
  await plan(page);
  await openPanel(page, "Weather");
  const shown = page.getByRole("group", { name: "Weather shown" });
  const map = page.getByRole("region", { name: "Map" }).locator("canvas");
  const legend = (name: string) => page.getByRole("list", { name: `${name} levels` });
  await expect(shown.getByRole("button", { pressed: true })).toHaveText("Overall");
  await expect(legend("Overall")).toBeVisible();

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
  await shown.getByRole("button", { name: "Wind" }).click();
  await expect(legend("Wind").getByRole("listitem")).toHaveText([
    "No Travelfrom 45 mph",
    "Severenot with this Load",
    "Highfrom 35 mph",
    "Moderatefrom 25 mph",
    "Lowbelow 25 mph",
    "Unknownno forecast",
  ]);
  await expect(page.getByText("a cell up to 35 mi wide")).toBeVisible();
});
