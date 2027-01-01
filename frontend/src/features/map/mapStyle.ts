// Versions before 25.2 contain a malformed color that MapLibre rejects.
export const mapStyleUrl = (key: string) =>
  `https://api.tomtom.com/style/1/style/25.2.3-0?map=2/basic_street-dark&key=${key}`;

/** Where the style, and then its tiles, come from. */
export const MAP_ORIGINS = [
  "https://api.tomtom.com",
  "https://a.api.tomtom.com",
  "https://b.api.tomtom.com",
  "https://c.api.tomtom.com",
  "https://d.api.tomtom.com",
];
