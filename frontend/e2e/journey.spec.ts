import {
  answerTrips,
  expect,
  FAR_AWAY,
  findRoutes,
  NO_MOTION,
  openPage,
  openPanel,
  routeLabel,
  test,
  timeSlider,
} from "./fixtures";

test.use({ ...FAR_AWAY, ...NO_MOTION });

test.beforeEach(async ({ page }) => {
  await answerTrips(page);
  await openPage(page);
});

test("plans a trip, opens a Checkpoint and drags through the weather", async ({
  page,
}) => {
  await findRoutes(page);

  const map = page.getByRole("region", { name: "Map" });
  await expect(map.getByRole("button", { name: /^Route \d,/ })).toHaveCount(3);

  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  await routeLabel(page, 1).click();
  await expect(routeLabel(page, 1)).toHaveAttribute("aria-pressed", "true");
  await openPanel(page, "Checkpoints");
  await page.getByRole("button", { name: "Mile 125" }).click();
  await expect(page.getByText("Wind of 45 mph or more")).toBeVisible();

  const track = await page.locator(".MuiSlider-root").boundingBox();
  if (!track) throw new Error("No slider");
  const y = track.y + track.height / 2;
  await page.mouse.move(track.x, y);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width / 2, y, { steps: 10 });
  await page.mouse.up();

  await expect(page.getByRole("region", { name: "Weather over time" })).toContainText(
    "Sat 9:00 AM",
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
  await expect(focused).toHaveText("More options");
  await keyboard.press("Enter");
  await keyboard.press("Tab");
  await keyboard.press("Tab");
  await keyboard.press("ArrowRight");
  await expect(focused).toHaveText("25 mi");
  await keyboard.press("Tab");
  await keyboard.press("Tab");
  await expect(focused).toHaveText("Find routes");
  await keyboard.press("Enter");

  // The results come next.
  await expect(focused).toHaveText("Take Route 3");
  await keyboard.press("Tab");
  await expect(focused).toHaveText("Why this route");
  await expect(focused).toHaveCSS("outline-style", "solid");
  await keyboard.press("Enter");
  await expect(focused).toHaveAccessibleName("Why Route 3");
  await keyboard.press("Escape");
  await expect(focused).toHaveText("Why this route");
  await expect(focused).toHaveAttribute("aria-expanded", "false");

  await keyboard.press("Tab");
  await keyboard.press("Enter");
  await keyboard.press("Tab");
  await expect(focused).toHaveAccessibleName("Close");
  await keyboard.press("Tab");
  await keyboard.press("Enter");
  await expect(routeLabel(page, 1)).toHaveAttribute("aria-pressed", "true");
  await keyboard.press("Escape");
  await expect(focused).toHaveText("Compare all 3");

  await keyboard.press("Tab");
  await keyboard.press("Tab");
  await expect(focused).toHaveText("Checkpoints");
  await keyboard.press("Enter");
  await expect(focused).toHaveAccessibleName("Checkpoints on Route 1");
  await keyboard.press("Tab");
  await keyboard.press("Tab");
  await keyboard.press("Enter");
  await expect(focused).toHaveAttribute("aria-expanded", "true");
  await keyboard.press("Escape");
  await keyboard.press("Tab");
  await expect(timeSlider(page)).toBeFocused();
  await keyboard.press("Tab");
  await expect(focused).toHaveAccessibleName("Map");
  await keyboard.press("Tab");
  await expect(focused).toHaveAccessibleName(/^Route 1,/);
});

test("takes the driver to the first field to correct", async ({ page }) => {
  await page.getByRole("button", { name: "Find routes" }).click();

  await expect(page.getByLabel("Origin")).toBeFocused();
});

test("a small phone keeps half of its screen for the map", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "Only a phone has the sign above the map.");
  await page.setViewportSize({ width: 360, height: 740 });
  await findRoutes(page);

  async function expectRoom(share: number) {
    const sign = await page
      .getByRole("region", { name: "Recommendation" })
      .boundingBox();
    const bar = await page.getByRole("button", { name: "Checkpoints" }).boundingBox();
    const room = (bar?.y ?? 0) - ((sign?.y ?? 0) + (sign?.height ?? 740));
    expect(room).toBeGreaterThan(740 * share);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  }
  await expectRoom(0.5);
  await routeLabel(page, 2).click();
  await expectRoom(0.45);

  await openPanel(page, "Weather");
  await page
    .getByRole("group", { name: "Weather shown" })
    .getByRole("button", { name: "Wind" })
    .click();
  await expect(page.getByRole("list", { name: "Wind levels" })).toContainText(
    "from 35 mph",
  );
  await openPanel(page, "Weather");
  await page.getByRole("button", { name: "Edit" }).click();
  await expect(page.getByLabel("Origin")).toBeInViewport();
});

test("every button is big enough for a finger", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Only phones are used with fingers.");
  await findRoutes(page);
  await expect(routeLabel(page, 3)).toBeVisible();
  for (const name of ["Why", "Compare", "Weather", "Checkpoints"] as const) {
    await openPanel(page, name);
    for (const button of await page.getByRole("button").all()) {
      const box = await button.boundingBox();
      const label = await button.getAttribute("aria-label");
      const text = label ?? (await button.innerText());
      expect(box?.height, text).toBeGreaterThanOrEqual(44);
      expect(box?.width, text).toBeGreaterThanOrEqual(44);
    }
  }
});
