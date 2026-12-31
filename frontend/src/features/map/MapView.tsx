import { Alert, Box } from "@mui/material";
import { type LngLatBoundsLike, Map as MapLibreMap, setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef, useState } from "react";

setWorkerUrl(workerUrl);

// Versions before 25.2 contain a malformed color that MapLibre rejects.
const STYLE_URL = `https://api.tomtom.com/style/1/style/25.2.3-0?map=2/basic_street-dark&key=${import.meta.env.VITE_TOMTOM_MAP_KEY}`;

const CONTIGUOUS_US: LngLatBoundsLike = [
  [-125, 24.4],
  [-66.9, 49.4],
];

export default function MapView() {
  const container = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!container.current) return;
    let map: MapLibreMap;
    try {
      map = new MapLibreMap({
        container: container.current,
        style: STYLE_URL,
        bounds: CONTIGUOUS_US,
        fitBoundsOptions: { padding: 16 },
        attributionControl: { compact: false, customAttribution: "© TomTom" },
      });
    } catch {
      setFailed(true); // The browser has no WebGL.
      return;
    }
    map.on("error", ({ error }) => {
      console.error("Map error:", error.message);
      // Single missing tiles are harmless; a missing style leaves the map blank.
      if (!map.isStyleLoaded() && !map.getStyle()) setFailed(true);
    });
    return () => map.remove();
  }, []);

  return (
    <Box
      component="section"
      aria-label="Map"
      sx={{ position: "relative", height: "100%" }}
    >
      <Box ref={container} sx={{ height: "100%" }} />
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
