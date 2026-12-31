import type { Page } from "@playwright/test";
import {
  answerTrips,
  expect,
  FAR_AWAY,
  findRoutes,
  NO_MOTION,
  openPage,
  test,
  timeSlider,
} from "./fixtures";

test.use({ ...FAR_AWAY, ...NO_MOTION });

test.beforeEach(async ({ page }) => {
  await answerTrips(page);
  await openPage(page);
});

const cards = (page: Page) =>
  page
    .getByRole("region", { name: "Route Options" })
    .getByRole("button", { name: /^Route \d/ });

test("plans a trip, opens a Checkpoint and drags through the weather", async ({
  page,
}) => {
  await findRoutes(page);

  await expect(cards(page)).toHaveCount(3);
  const map = page.getByRole("region", { name: "Map" });
  await expect(map.getByRole("button", { name: /^Route \d$/ })).toHaveCount(3);

  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  await cards(page).nth(0).click();
  await expect(cards(page).nth(0)).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Mile 125" }).click();
  await expect(page.getByText("Wind of 45 mph or more")).toBeVisible();

  await timeSlider(page).scrollIntoViewIfNeeded();
  const track = await page.locator(".MuiSlider-root").boundingBox();
  if (!track) throw new Error("No slider");
  const y = track.y + track.height / 2;
  await page.mouse.move(track.x, y);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width / 2, y, { steps: 10 });
  await page.mouse.up();

  await expect(page.getByRole("region", { name: "Weather over time" })).toContainText(
    "Sat, Jan 2, 9:00 AM CST",
  );
  expect(requests).toEqual([]);
});

test("works with the keyboard alone", async ({ page, isMobile }) => {
  test.skip(isMobile, "Phones have no Tab key.");
  const { keyboard } = page;
  const focused = page.locator(":focus");

  await keyboard.press("Tab");
  for (const _ of ["Origin", "Destination"]) {
    await keyboard.type("houst");
    await expect(page.getByRole("option").first()).toBeVisible();
    await keyboard.press("ArrowDown");
    await keyboard.press("Enter");
    await keyboard.press("Tab");
  }
  await page.getByLabel("Load (lb)").focus();
  await keyboard.type("40000");
  await keyboard.press("Tab");
  await keyboard.press("Tab");
  await keyboard.press("ArrowRight");
  await expect(focused).toHaveText("25 mi");
  await keyboard.press("Tab");
  await keyboard.press("Tab");
  await expect(focused).toHaveText("Find routes");
  await keyboard.press("Enter");

  // The results come next.
  await expect(focused).toHaveText("Houston, TX to Houston, TX");
  await keyboard.press("Tab");
  await expect(focused).toHaveText("Change trip");
  await keyboard.press("Tab");
  await expect(focused).toHaveCSS("outline-style", "solid");
  await keyboard.press("Enter");
  await expect(cards(page).nth(0)).toHaveAttribute("aria-pressed", "true");

  await keyboard.press("Tab");
  await expect(focused).toHaveText("Skip Checkpoints");
  await keyboard.press("Tab");
  await keyboard.press("Enter");
  await expect(focused).toHaveAttribute("aria-expanded", "true");
  await keyboard.press("Shift+Tab");
  await keyboard.press("Enter");
  await keyboard.press("Tab");
  await expect(focused).toContainText("Route 2");
});

test("takes the driver to the first field to correct", async ({ page }) => {
  await page.getByRole("button", { name: "Find routes" }).click();

  await expect(page.getByLabel("Origin")).toBeFocused();
});

test("nothing is wider than a small phone, and the map stays in view", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "Only a phone scrolls the whole page.");
  await page.setViewportSize({ width: 360, height: 740 });
  await findRoutes(page);
  await page
    .getByRole("group", { name: "Weather shown" })
    .getByRole("button", { name: "Wind" })
    .click();

  await expect(page.getByRole("list", { name: "Wind levels" })).toContainText(
    "from 35 mph",
  );
  await cards(page).nth(2).click();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBe(360);
  // The map library gives its canvas the same name.
  const map = await page.getByRole("region", { name: "Map" }).first().boundingBox();
  expect(map?.y).toBe(0);
  const card = await cards(page).nth(2).boundingBox();
  expect(card?.y).toBeGreaterThanOrEqual(map?.height ?? 0);

  await page.getByRole("button", { name: "Change trip" }).click();
  await expect(page.getByLabel("Origin")).toBeInViewport();
});
