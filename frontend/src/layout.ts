/**
 * On a phone the page scrolls and the map stays at the top, so a chosen route or
 * Checkpoint is seen on it. Small viewport units keep its size while toolbars hide.
 */
export const PHONE_MAP_HEIGHT = "40svh";

/** Keeps something scrolled into view from ending up under the phone's map. */
export const CLEAR_OF_MAP = {
  scrollMarginTop: { xs: `calc(${PHONE_MAP_HEIGHT} + 8px)`, md: "8px" },
  scrollMarginBottom: "8px",
};
