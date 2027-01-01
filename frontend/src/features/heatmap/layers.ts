import type { HeatmapLayer } from "../../api/trips";

export const LAYERS: { id: HeatmapLayer; name: string }[] = [
  { id: "risk", name: "Overall" },
  { id: "wind", name: "Wind" },
  { id: "rain", name: "Rain" },
  { id: "snow", name: "Snow" },
];
