import { test as base } from "@playwright/test";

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

export { expect } from "@playwright/test";
