import { expect, test } from "./fixtures";

for (const database of ["up", "down"]) {
  test(`shows the map and status with the database ${database}`, async ({ page }) => {
    await page.route("**/api/v1/health", (route) =>
      route.fulfill({ json: { status: "ok", database } }),
    );

    await page.goto("/");

    await expect(page.getByRole("status")).toHaveText(
      `Service online · Database ${database}`,
    );
    await expect(page.locator("canvas")).toBeVisible();
    await expect(page.getByText("© TomTom")).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
  });
}

test("says so when the service or map can't load", async ({ page }) => {
  await page.route("**/api/v1/health", (route) =>
    route.fulfill({ status: 502, body: "Bad gateway" }),
  );
  await page.route("https://api.tomtom.com/style/**", (route) =>
    route.fulfill({ status: 403, json: {} }),
  );

  await page.goto("/");

  await expect(page.getByRole("status")).toHaveText("Service unavailable");
  await expect(page.getByRole("alert")).toContainText("The map couldn't load");
});
