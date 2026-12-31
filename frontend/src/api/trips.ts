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

export interface RouteOption {
  id: number;
  long_detour: boolean;
  /** Made by this app, because the routing service returned too few. */
  generated: boolean;
  distance_miles: number;
  driving_seconds: number;
  /** UTC. */
  arrival: string;
  shape: [lon: number, lat: number][];
}

export interface TripPlan {
  /** UTC. */
  departure: string;
  origin: TripEnd;
  destination: TripEnd;
  /** One to three, quickest first. */
  options: RouteOption[];
}

export async function suggestPlaces(
  text: string,
  signal: AbortSignal,
): Promise<Place[]> {
  const query = new URLSearchParams({ q: text });
  const { places } = await request<{ places: Place[] }>(`/places?${query}`, { signal });
  return places;
}

export function planTrip(trip: TripRequest): Promise<TripPlan> {
  return request<TripPlan>("/trips", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(trip),
  });
}
