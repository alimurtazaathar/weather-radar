import { test as base, expect, type Page } from "@playwright/test";
import houston from "./samples/places-houston.json" with { type: "json" };
import trip from "./samples/trip-dallas-houston.json" with { type: "json" };

const EMPTY_STYLE = { version: 8, sources: {}, layers: [] };

/** Tests never reach live services: the map gets an empty style, the rest is blocked. */
export const test = base.extend({
  page: async ({ page, baseURL }, use) => {
    await page.route(
      (url) => url.origin !== baseURL,
      (route) => route.abort(),
    );
    await page.route("https://api.tomtom.com/style/**", (route) =>
      route.fulfill({ json: EMPTY_STYLE }),
    );
    await use(page);
  },
});

/** Far from every tested zone, so a time shown in the browser's zone fails. */
export const FAR_AWAY = { timezoneId: "Asia/Tokyo", locale: "en-US" };

/** The map jumps to the routes instead of flying, so only time moves the trucks. */
export const NO_MOTION = { contextOptions: { reducedMotion: "reduce" } } as const;

/** Opens the page on a fixed day, with Houston for every search. */
export async function openPage(page: Page) {
  await page.clock.setFixedTime("2027-01-01T14:00:00Z");
  await page.route("**/api/v1/health", (route) =>
    route.fulfill({ json: { status: "ok", database: "up" } }),
  );
  await page.route("**/api/v1/places?*", (route) => route.fulfill({ json: houston }));
  await page.goto("/");
}

/** Every trip gets this result. */
export async function answerTrips(page: Page, result: unknown = trip) {
  await page.route("**/api/v1/trips", (route) => route.fulfill({ json: result }));
}

export async function choosePlace(
  page: Page,
  field: string,
  text: string,
  name: string,
) {
  await page.getByRole("combobox", { name: field }).pressSequentially(text);
  await page.getByRole("option", { name, exact: true }).click();
}

/** Fills in the form and sends it. */
export async function findRoutes(page: Page) {
  await choosePlace(page, "Origin", "houst", "Houston, TX");
  await choosePlace(page, "Destination", "houst", "Houston, TX");
  await page.getByLabel("Load (lb)").fill("40,000");
  await page.getByRole("button", { name: "Find routes" }).click();
}

/** A route's label on the map. */
export const routeLabel = (page: Page, id: number) =>
  page
    .getByRole("region", { name: "Map" })
    .getByRole("button", { name: new RegExp(`^Route ${id},`) });

/** Buttons have shorter names on a phone. */
export async function openPanel(
  page: Page,
  name: "Why" | "Compare" | "Weather" | "Checkpoints",
) {
  await page.getByRole("button", { name: new RegExp(`^${name}`) }).click();
}

/** Selects a route in the table of all routes. */
export async function selectRoute(page: Page, id: number) {
  const button = page.getByRole("button", { name: `Route ${id}`, exact: true });
  if (!(await button.isVisible())) await openPanel(page, "Compare");
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
}

export const timeSlider = (page: Page) =>
  page.getByRole("slider", { name: "Time after departure" });

export { expect } from "@playwright/test";
