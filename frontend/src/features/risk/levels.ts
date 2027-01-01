import type { RiskLevel } from "../../api/trips";

export interface Level {
  id: RiskLevel | "unknown";
  name: string;
  color: string;
}

/** Safest first. */
export const LEVELS: Level[] = [
  { id: "low", name: "Low", color: "#00804f" },
  { id: "moderate", name: "Moderate", color: "#e9b81e" },
  { id: "high", name: "High", color: "#ef7d1a" },
  { id: "severe", name: "Severe", color: "#a8152b" },
  { id: "no_travel", name: "No Travel", color: "#d4202c" },
];

/** No forecast. Not a Risk Level, and never shown as Low. */
export const UNKNOWN: Level = { id: "unknown", name: "Unknown", color: "#59645e" };

/** Worst first, with Unknown last. */
export const WORST_FIRST: Level[] = [...LEVELS.toReversed(), UNKNOWN];

export function levelOf(id: RiskLevel | null): Level {
  return LEVELS.find((level) => level.id === id) ?? UNKNOWN;
}
