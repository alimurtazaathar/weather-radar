import type { StyleSpecification } from "maplibre-gl";

// Versions before 25.2 contain a malformed color that MapLibre rejects.
export const mapStyleUrl = (key: string) =>
  `https://api.tomtom.com/style/1/style/25.2.3-0?map=2/basic_street-light&key=${key}`;

/** Where the style, and then its tiles, come from. */
export const MAP_ORIGINS = [
  "https://api.tomtom.com",
  "https://a.api.tomtom.com",
  "https://b.api.tomtom.com",
  "https://c.api.tomtom.com",
  "https://d.api.tomtom.com",
];

/** The map in soft greys, so that only the routes and the weather have color. */
export function inGrey(style: StyleSpecification): StyleSpecification {
  const layers = style.layers
    // Attractions and shops only distract a driver.
    .filter(({ id }) => id !== "POI")
    .map((layer) => {
      if (!("paint" in layer) || !layer.paint) return layer;
      const isText = layer.type === "symbol";
      return {
        ...layer,
        paint: {
          ...(greyed(layer.paint, isText) as object),
          ...(isText && { "icon-opacity": 0.45 }),
        },
      } as typeof layer;
    });
  return { ...style, layers };
}

/** Replaces every color in a style value, wherever it is nested. */
function greyed(value: unknown, isText: boolean): unknown {
  if (Array.isArray(value)) return value.map((item) => greyed(item, isText));
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([name, item]) => [name, greyed(item, isText)]),
    );
  }
  // TomTom writes all its colors as hsl() or hsla().
  const color = typeof value === "string" && value.match(/^hsla?\(([^)]+)\)$/);
  if (!color) return value;
  const [hue = 0, saturation = 0, lightness = 0, alpha = 1] = (color[1] ?? "")
    .split(/[\s,/]+/)
    .filter(Boolean)
    .map(Number.parseFloat);
  const bright = brightness(hue, saturation / 100, lightness / 100);
  // Names keep their contrast. Everything else gets lighter and closer together.
  const grey = isText ? bright : Math.min(bright * 0.87 + 0.095, 1);
  return `hsla(0, 0%, ${(grey * 100).toFixed(1)}%, ${alpha})`;
}

/** How light a color looks, from 0 to 1. */
function brightness(hue: number, saturation: number, lightness: number): number {
  const spread = saturation * Math.min(lightness, 1 - lightness);
  const channel = (offset: number) => {
    const step = (offset + hue / 30) % 12;
    return lightness - spread * Math.max(-1, Math.min(step - 3, 9 - step, 1));
  };
  return 0.2126 * channel(0) + 0.7152 * channel(8) + 0.0722 * channel(4);
}
