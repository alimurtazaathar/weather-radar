import { Alert, Box } from "@mui/material";
import {
  type LngLatBoundsLike,
  Map as MapLibreMap,
  type Marker,
  setWorkerUrl,
} from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef, useState } from "react";
import type { RouteOption } from "../../api/trips";
import { RiskLegend } from "../risk/RiskLegend";
import "./map.css";
import {
  addRestStopMarkers,
  addRouteLayers,
  addRouteMarkers,
  fitRoutes,
  showCheckpoints,
  showRoutes,
  styleRouteMarkers,
} from "./routeLayers";

setWorkerUrl(workerUrl);

// Versions before 25.2 contain a malformed color that MapLibre rejects.
const STYLE_URL = `https://api.tomtom.com/style/1/style/25.2.3-0?map=2/basic_street-dark&key=${import.meta.env.VITE_TOMTOM_MAP_KEY}`;

const CONTIGUOUS_US: LngLatBoundsLike = [
  [-125, 24.4],
  [-66.9, 49.4],
];

const ATTRIBUTION = [
  "© TomTom",
  '<a href="https://open-meteo.com/">Weather data by Open-Meteo.com</a>',
];

interface Props {
  /** Keep the same array between renders: a new one moves the map to fit it. */
  options: RouteOption[];
  selectedId: number | null;
  onSelect: (id: number) => void;
  /** An index into the selected route's Checkpoints. */
  openCheckpoint: number | null;
  onOpenCheckpoint: (index: number) => void;
}

export default function MapView({
  options,
  selectedId,
  onSelect,
  openCheckpoint,
  onOpenCheckpoint,
}: Props) {
  const container = useRef<HTMLDivElement>(null);
  const markers = useRef(new Map<number, Marker>());
  const latestOnSelect = useRef(onSelect);
  const latestOnOpenCheckpoint = useRef(onOpenCheckpoint);
  // Set once the style has loaded, so layers can be added.
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    latestOnSelect.current = onSelect;
    latestOnOpenCheckpoint.current = onOpenCheckpoint;
  }, [onSelect, onOpenCheckpoint]);

  useEffect(() => {
    if (!container.current) return;
    let created: MapLibreMap;
    try {
      created = new MapLibreMap({
        container: container.current,
        style: STYLE_URL,
        bounds: CONTIGUOUS_US,
        fitBoundsOptions: { padding: 16 },
        attributionControl: { compact: false, customAttribution: ATTRIBUTION },
      });
    } catch {
      setFailed(true); // The browser has no WebGL.
      return;
    }
    created.on("error", ({ error }) => {
      console.error("Map error:", error.message);
      // Single missing tiles are harmless; a missing style leaves the map blank.
      if (!created.isStyleLoaded() && !created.getStyle()) setFailed(true);
    });
    created.once("style.load", () => {
      addRouteLayers(
        created,
        (id) => latestOnSelect.current(id),
        (index) => latestOnOpenCheckpoint.current(index),
      );
      setMap(created);
    });
    return () => {
      setMap(null);
      created.remove();
    };
  }, []);

  useEffect(() => {
    if (!map) return;
    fitRoutes(map, options);
    const added = addRouteMarkers(map, options, (id) => latestOnSelect.current(id));
    markers.current = added;
    return () => {
      for (const marker of added.values()) marker.remove();
    };
  }, [map, options]);

  useEffect(() => {
    if (!map) return;
    showRoutes(map, options, selectedId);
    styleRouteMarkers(markers.current, selectedId);
  }, [map, options, selectedId]);

  // Only the selected route's, so labels of three routes don't cover each other.
  useEffect(() => {
    if (!map) return;
    const added = addRestStopMarkers(
      map,
      options.filter(({ id }) => id === selectedId),
    );
    return () => {
      for (const marker of added) marker.remove();
    };
  }, [map, options, selectedId]);

  useEffect(() => {
    if (!map) return;
    const selected = options.find(({ id }) => id === selectedId);
    showCheckpoints(map, selected?.checkpoints ?? [], openCheckpoint);
  }, [map, options, selectedId, openCheckpoint]);

  return (
    <Box
      component="section"
      aria-label="Map"
      sx={{ position: "relative", height: "100%" }}
    >
      <Box ref={container} sx={{ height: "100%" }} />
      {options.length > 0 && <RiskLegend />}
      {failed && (
        <Alert
          severity="error"
          sx={{ position: "absolute", top: 16, left: 16, right: 16 }}
        >
          The map couldn't load. Refresh the page to try again.
        </Alert>
      )}
    </Box>
  );
}
