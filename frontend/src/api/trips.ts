import { request } from "./client";

export interface Place {
  id: string;
  name: string;
  lat: number;
  lon: number;
  time_zone: string;
}

export interface TripRequest {
  origin: { lat: number; lon: number };
  destination: { lat: number; lon: number };
  /** Origin local time, such as 2027-01-31T08:00. */
  departure: string;
  load_lb: number;
  empty_weight_lb: number;
  checkpoint_interval_miles: number;
  rest_stops: boolean;
}

interface TripEnd {
  lat: number;
  lon: number;
  time_zone: string;
}

export type RiskLevel = "low" | "moderate" | "high" | "severe" | "no_travel";

/** A place on a Route Option and when the truck is there. */
export interface RoutePosition {
  mile: number;
  /** UTC. */
  time: string;
  time_zone: string;
}

/** Time off that safety rules require. The truck stands still from start to end. */
export interface RestStop {
  mile: number;
  lat: number;
  lon: number;
  /** UTC. */
  start: string;
  /** UTC. */
  end: string;
  duration_seconds: number;
  time_zone: string;
  reason: string;
  /** The regulation that requires it. */
  rule: string;
}

/** Null weather values have no forecast. */
export interface Checkpoint {
  mile: number;
  segment_miles: number;
  lat: number;
  lon: number;
  /** UTC. */
  arrival: string;
  time_zone: string;
  wind_mph: number | null;
  gust_mph: number | null;
  /** In the hour the truck is there. */
  rain_in: number | null;
  snow_in: number | null;
  /** Null is Unknown. */
  level: RiskLevel | null;
  reason: string;
  gust_warning: "strong" | "dangerous" | null;
  /** First and last index in the route's shape of this Checkpoint's Segment. */
  shape_range: [first: number, last: number];
}

export interface RouteOption {
  id: number;
  long_detour: boolean;
  /** Made by this app, because the routing service returned too few. */
  generated: boolean;
  distance_miles: number;
  driving_seconds: number;
  rest_seconds: number;
  /** UTC. */
  arrival: string;
  shape: [lon: number, lat: number][];
  /** When the truck is at each point of the shape, in seconds from departure. */
  shape_seconds: number[];
  risk: { miles: Record<RiskLevel | "unknown", number>; average: number };
  rest_stops: RestStop[];
  no_travel: { from: RoutePosition; to: RoutePosition }[];
  checkpoints: Checkpoint[];
}

export type Hazard = "wind" | "rain" | "snow";

/** Overall risk, or one hazard. */
export type HeatmapLayer = "risk" | Hazard;

/** Weather across the Corridor for each hour from departure to 48 hours later. */
export interface Heatmap {
  cell_degrees: number;
  /** Times `cell_degrees`, these are a cell's south and west edges. */
  cells: [row: number, column: number][];
  /**
   * One string per cell with one character per hour: 0 for Low to 4 for No Travel,
   * and - for Unknown.
   */
  levels: Record<HeatmapLayer, string[]>;
  /** The values that get each level with this Load. Null when none do. */
  legend: Record<Hazard, Record<RiskLevel, string | null>>;
}

export interface TripPlan {
  /** UTC. */
  departure: string;
  origin: TripEnd;
  destination: TripEnd;
  /** One to three, quickest first. */
  options: RouteOption[];
  recommendation: {
    /** The least dangerous option when it is not safe to depart. */
    option_id: number;
    safe_to_depart: boolean;
    reason: string;
  };
  heatmap: Heatmap;
}

export async function suggestPlaces(
  text: string,
  signal: AbortSignal,
): Promise<Place[]> {
  // Searches are limited, so spelling the same text one way makes better use of caches.
  const q = text.toLowerCase().replace(/\s+/g, " ");
  const query = new URLSearchParams({ q });
  const { places } = await request<{ places: Place[] }>(`/places?${query}`, { signal });
  return places;
}

export async function planTrip(trip: TripRequest): Promise<TripPlan> {
  const stop = keepConnectionInUse();
  try {
    return await request<TripPlan>("/trips", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(trip),
    });
  } finally {
    stop();
  }
}

const KEEP_IN_USE_MS = 3000;

/**
 * Some networks drop a connection that is silent while a long trip is planned. The
 * reply is then lost, and the browser takes two minutes to notice. Small requests
 * share the connection, so it is never silent for long.
 */
function keepConnectionInUse(): () => void {
  const timer = setInterval(() => {
    fetch("/favicon.svg", { method: "HEAD", cache: "no-store" }).catch(() => {});
  }, KEEP_IN_USE_MS);
  return () => clearInterval(timer);
}
