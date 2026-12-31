import type { RiskLevel } from "../../api/trips";

export interface Level {
  id: RiskLevel | "unknown";
  name: string;
  color: string;
}

/** Safest first. */
export const LEVELS: Level[] = [
  { id: "low", name: "Low", color: "#2dd4bf" },
  { id: "moderate", name: "Moderate", color: "#fde047" },
  { id: "high", name: "High", color: "#fb923c" },
  { id: "severe", name: "Severe", color: "#ef4444" },
  { id: "no_travel", name: "No Travel", color: "#d946ef" },
];

/** No forecast. Not a Risk Level, and never shown as Low. */
export const UNKNOWN: Level = { id: "unknown", name: "Unknown", color: "#94a3b8" };

export function levelOf(id: RiskLevel | null): Level {
  return LEVELS.find((level) => level.id === id) ?? UNKNOWN;
}
