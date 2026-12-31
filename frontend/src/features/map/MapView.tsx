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
import type { HeatmapLayer, RouteOption, TripPlan } from "../../api/trips";
import { PHONE_MAP_HEIGHT } from "../../layout";
import { addCorridor } from "../heatmap/corridorLayer";
import { TimeBar } from "../heatmap/TimeBar";
import { addTrucks } from "../heatmap/trucks";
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

const NO_OPTIONS: RouteOption[] = [];

interface Props {
  /** Keep the same plan between renders: a new one moves the map to fit it. */
  plan: TripPlan | null;
  selectedId: number | null;
  onSelect: (id: number) => void;
  /** An index into the selected route's Checkpoints. */
  openCheckpoint: number | null;
  onOpenCheckpoint: (index: number) => void;
}

export default function MapView({
  plan,
  selectedId,
  onSelect,
  openCheckpoint,
  onOpenCheckpoint,
}: Props) {
  const options = plan?.options ?? NO_OPTIONS;
  const container = useRef<HTMLDivElement>(null);
  const markers = useRef(new Map<number, Marker>());
  const latestOnSelect = useRef(onSelect);
  const latestOnOpenCheckpoint = useRef(onOpenCheckpoint);
  // Set once the style has loaded, so layers can be added.
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const [failed, setFailed] = useState(false);
  const [layer, setLayer] = useState<HeatmapLayer>("risk");
  // Read when the map repaints. Not state, so dragging the slider renders nothing here.
  const shown = useRef({ layer, hour: 0 });
  const trucks = useRef<ReturnType<typeof addTrucks> | null>(null);
  const requestPaint = useRef<(() => void) | null>(null);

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
    map.resize(); // The slider has just changed its height.
    const zoom = fitRoutes(map, options);
    const added = addRouteMarkers(map, options, zoom, (id) =>
      latestOnSelect.current(id),
    );
    markers.current = added;
    return () => {
      for (const marker of added.values()) marker.remove();
    };
  }, [map, options]);

  useEffect(() => {
    if (!map || !plan) return;
    const corridor = addCorridor(map, plan.heatmap);
    const added = addTrucks(map, plan.options);
    trucks.current = added;
    let frame = 0;
    function paint() {
      frame = 0;
      corridor.paint(shown.current.layer, shown.current.hour);
      added.move(shown.current.hour);
    }
    // At most once for each frame, however many times the slider moves.
    requestPaint.current = () => {
      frame ||= requestAnimationFrame(paint);
    };
    shown.current.hour = 0;
    paint();
    return () => {
      cancelAnimationFrame(frame);
      requestPaint.current = null;
      corridor.remove();
      added.remove();
    };
  }, [map, plan]);

  useEffect(() => {
    if (!map) return;
    showRoutes(map, options, selectedId);
    styleRouteMarkers(markers.current, selectedId);
    trucks.current?.highlight(selectedId);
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

  function changeLayer(next: HeatmapLayer) {
    setLayer(next);
    shown.current.layer = next;
    requestPaint.current?.();
  }

  return (
    <Box
      sx={{
        // On a phone its parts join the page, where the map stays at the top.
        display: { xs: "contents", md: "flex" },
        flexDirection: "column",
        position: "relative",
        flex: 1,
        minWidth: 0,
      }}
    >
      <Box
        component="section"
        aria-label="Map"
        sx={{
          position: { xs: plan ? "sticky" : "relative", md: "relative" },
          top: 0,
          // Above the cards that pass under it on a phone.
          zIndex: { xs: 2, md: 0 },
          height: { xs: plan ? PHONE_MAP_HEIGHT : "30svh", md: "auto" },
          flex: { xs: "none", md: 1 },
          minHeight: 0,
          display: "flex",
          flexDirection: "column",
        }}
      >
        <Box ref={container} sx={{ flex: 1, minHeight: 0 }} />
        {failed && (
          <Alert
            severity="error"
            sx={{ position: "absolute", top: 16, left: 16, right: 16 }}
          >
            The map couldn't load. Refresh the page to try again.
          </Alert>
        )}
      </Box>
      {plan && (
        <TimeBar
          plan={plan}
          layer={layer}
          onLayerChange={changeLayer}
          onHourChange={(hour) => {
            shown.current.hour = hour;
            requestPaint.current?.();
          }}
        />
      )}
      {plan && <RiskLegend layer={layer} ranges={plan.heatmap.legend} />}
    </Box>
  );
}
