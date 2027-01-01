import type { Page } from "@playwright/test";
import {
  answerTrips,
  expect,
  findRoutes,
  openPage,
  openPanel,
  routeLabel,
  test,
  timeSlider,
} from "./fixtures";
import trip from "./samples/trip-dallas-houston.json" with { type: "json" };

test.beforeEach(async ({ page }) => {
  await answerTrips(page);
  await openPage(page);
});

const truck = (page: Page) => page.getByRole("img", { name: /^Truck on Route/ });

/** From the truck at departure to the truck at the destination, in pixels. */
async function routeLength(page: Page): Promise<number> {
  await timeSlider(page).focus();
  const places: number[][] = [];
  for (const key of ["Home", "End"]) {
    await page.keyboard.press(key);
    await page.waitForTimeout(100);
    const box = await truck(page).boundingBox();
    places.push([box?.x ?? 0, box?.y ?? 0]);
  }
  const [[x = 0, y = 0] = [], [toX = 0, toY = 0] = []] = places;
  return Math.hypot(toX - x, toY - y);
}

/** Between the sign and the bar at the bottom, clear of labels and buttons. */
async function freeSpot(page: Page) {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  return width < 900
    ? { x: width * 0.06, y: height * 0.5 }
    : { x: width * 0.45, y: height * 0.7 };
}

const NUDGES: [name: string, nudge: (page: Page) => Promise<void>][] = [
  ["scroll", (page) => page.mouse.wheel(0, 120)],
  [
    "drag",
    async (page) => {
      const { x, y } = await freeSpot(page);
      await page.mouse.down();
      await page.mouse.move(x + 6, y + 6, { steps: 3 });
      await page.mouse.up();
    },
  ],
];

for (const [name, nudge] of NUDGES) {
  test(`a small ${name} doesn't stop the map on its way to the routes`, async ({
    page,
  }) => {
    const { x, y } = await freeSpot(page);
    await findRoutes(page);
    await expect(timeSlider(page)).toBeVisible();
    await page.mouse.move(x, y);
    await page.waitForTimeout(200);

    await nudge(page);
    await page.waitForTimeout(1500);

    // The whole country would leave less than 100 pixels between the two cities.
    expect(await routeLength(page)).toBeGreaterThan(350);
  });
}

test("Checkpoints are on the map from the start, and open their details", async ({
  page,
}) => {
  await findRoutes(page);
  await expect(timeSlider(page)).toBeVisible();
  await page.waitForTimeout(1500);
  const start = await truck(page).boundingBox();
  if (!start) throw new Error("The truck isn't on the map");
  // Moves the truck off the first Checkpoint.
  await timeSlider(page).focus();
  await page.keyboard.press("End");

  await page.mouse.click(start.x + start.width / 2, start.y + start.height / 2);

  await expect(
    page
      .getByRole("list", { name: "Checkpoints on Route 3" })
      .getByRole("button", { expanded: true }),
  ).toContainText("Mile 0");
});

test("the map can be moved once it has arrived", async ({ page }) => {
  await findRoutes(page);
  await expect(timeSlider(page)).toBeVisible();
  await page.waitForTimeout(1500);
  const before = await truck(page).boundingBox();

  const { x, y } = await freeSpot(page);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y + 30, { steps: 5 });
  await page.mouse.up();

  await expect
    .poll(async () => (await truck(page).boundingBox())?.x)
    .toBeGreaterThan((before?.x ?? 0) + 40);
});

test.describe("without motion", () => {
  test.use({ contextOptions: { reducedMotion: "reduce" } });

  test("selecting a route moves to it, and showing all moves back", async ({
    page,
  }) => {
    // Route 1 covers the northern half only, so its own view is closer.
    const [first, ...others] = trip.options;
    const half = Math.floor((first?.shape.length ?? 0) / 2);
    const short = {
      ...first,
      shape: first?.shape.slice(0, half),
      shape_seconds: first?.shape_seconds.slice(0, half),
    };
    await answerTrips(page, { ...trip, options: [short, ...others] });
    await findRoutes(page);
    const place = async () => {
      await page.waitForTimeout(300);
      return routeLabel(page, 3).boundingBox();
    };
    const all = await place();

    await routeLabel(page, 1).click();
    const length = await routeLength(page);
    expect(length).toBeGreaterThan(150);
    await page.getByRole("button", { name: "Show all" }).click();

    const again = await place();
    expect(again?.x).toBeCloseTo(all?.x ?? 0, 0);
    expect(again?.y).toBeCloseTo(all?.y ?? 0, 0);
  });

  test("labels keep clear of each other and of what covers the map", async ({
    page,
  }) => {
    await findRoutes(page);
    await expect(routeLabel(page, 3)).toBeVisible();

    for (const panel of [null, "Why", "Compare", "Weather", "Checkpoints"] as const) {
      if (panel) await openPanel(page, panel);
      await page.waitForTimeout(300);
      const boxes = await page.evaluate(() =>
        [...document.querySelectorAll(".route-label, [data-covers]")]
          .map((element) => ({
            label: element.matches(".route-label"),
            box: element.getBoundingClientRect(),
          }))
          .filter(({ box }) => box.width > 0)
          .map(({ label, box: { left, right, top, bottom } }) => ({
            label,
            left,
            right,
            top,
            bottom,
          })),
      );
      const labels = boxes.filter(({ label }) => label);
      expect(labels, `${panel}`).toHaveLength(3);
      for (const a of labels) {
        for (const b of boxes) {
          const apart =
            a === b ||
            a.right <= b.left ||
            b.right <= a.left ||
            a.bottom <= b.top ||
            b.bottom <= a.top;
          expect(apart, `${panel}: ${JSON.stringify([a, b])}`).toBe(true);
        }
      }
    }
  });
});
