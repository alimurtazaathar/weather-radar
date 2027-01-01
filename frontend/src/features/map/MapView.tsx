import { Alert, Box } from "@mui/material";
import {
  type LngLatBoundsLike,
  Map as MapLibreMap,
  type Marker,
  MercatorCoordinate,
  setWorkerUrl,
} from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  type Ref,
  type RefObject,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import type { HeatmapLayer, RouteOption, TripPlan } from "../../api/trips";
import { addCorridor } from "../heatmap/corridorLayer";
import { addTruck } from "../heatmap/truck";
import { cameraFor, coveredBoxes, freeArea, moveTo } from "./camera";
import "./map.css";
import { inGrey, mapStyleUrl } from "./mapStyle";
import { addRouteLabels, arrangeRouteLabels, grown } from "./routeLabels";
import {
  addRestStopMarkers,
  addRouteLayers,
  restStopBoxes,
  showCheckpoints,
  showRoutes,
  WORLD_PX,
} from "./routeLayers";

setWorkerUrl(workerUrl);

const STYLE_URL = mapStyleUrl(import.meta.env.VITE_TOMTOM_MAP_KEY);

const CONTIGUOUS_US: LngLatBoundsLike = [
  [-125, 24.4],
  [-66.9, 49.4],
];

const ATTRIBUTION = [
  "© TomTom",
  '<a href="https://open-meteo.com/">Weather data by Open-Meteo.com</a>',
  "Estimates, not legal advice",
];

const NO_OPTIONS: RouteOption[] = [];

export interface MapHandle {
  /** Shows the hour that `hour` holds now. */
  repaint: () => void;
}

interface Props {
  ref: Ref<MapHandle>;
  /** Keep the same plan between renders: a new one moves the map to fit it. */
  plan: TripPlan | null;
  selectedId: number | null;
  onSelect: (id: number) => void;
  /** Shows the Checkpoints of the selected route, or else of the recommended one. */
  showCheckpoints: boolean;
  /** An index into those Checkpoints. */
  openCheckpoint: number | null;
  onOpenCheckpoint: (index: number) => void;
  layer: HeatmapLayer;
  /** Hours after departure. */
  hour: RefObject<number>;
  /** The open panel, if any. */
  coveredBy: string | null;
  /** The form covers the routes, so the map rests and shows no labels. */
  editing: boolean;
}

export default function MapView({
  ref,
  plan,
  selectedId,
  onSelect,
  showCheckpoints: showDots,
  openCheckpoint,
  onOpenCheckpoint,
  layer,
  hour,
  coveredBy,
  editing,
}: Props) {
  const options = plan?.options ?? NO_OPTIONS;
  const mainId = selectedId ?? plan?.recommendation.option_id ?? null;
  const main = options.find(({ id }) => id === mainId) ?? null;

  const container = useRef<HTMLDivElement>(null);
  const latest = useRef({ onSelect, onOpenCheckpoint, layer });
  // Set once the style has loaded, so layers can be added.
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const [failed, setFailed] = useState(false);
  const [size, setSize] = useState("");

  const labels = useRef(new Map<number, Marker>());
  const corridor = useRef<ReturnType<typeof addCorridor> | null>(null);
  const truck = useRef<ReturnType<typeof addTruck> | null>(null);
  const frame = useRef(0);
  // What the map last moved to, and whether the driver has moved it since.
  const shown = useRef({ options, selectedId, moved: false });

  useEffect(() => {
    latest.current = { onSelect, onOpenCheckpoint, layer };
  }, [onSelect, onOpenCheckpoint, layer]);

  useEffect(() => {
    if (!container.current) return;
    let created: MapLibreMap;
    try {
      created = new MapLibreMap({
        container: container.current,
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
    created.on("resize", () => {
      const { clientWidth, clientHeight } = created.getContainer();
      setSize(`${clientWidth}x${clientHeight}`);
    });
    created.on("movestart", ({ originalEvent }) => {
      if (originalEvent) shown.current.moved = true;
    });
    created.once("style.load", () => {
      addRouteLayers(
        created,
        (id) => latest.current.onSelect(id),
        (index) => latest.current.onOpenCheckpoint(index),
      );
      setMap(created);
    });
    created.setStyle(STYLE_URL, { transformStyle: (_, next) => inGrey(next) });
    return () => {
      setMap(null);
      created.remove();
    };
  }, []);

  // At most once for each frame, however many times the slider moves.
  useImperativeHandle(ref, () => ({ repaint: requestPaint }));

  function requestPaint() {
    frame.current ||= requestAnimationFrame(() => {
      frame.current = 0;
      corridor.current?.paint(latest.current.layer, hour.current);
      truck.current?.move(hour.current);
    });
  }

  useEffect(() => {
    if (!map || !plan) return;
    const added = addRouteLabels(map, plan, (id) => latest.current.onSelect(id));
    labels.current = added;
    const weather = addCorridor(map, plan.heatmap);
    corridor.current = weather;
    return () => {
      for (const marker of added.values()) marker.remove();
      weather.remove();
      corridor.current = null;
    };
  }, [map, plan]);

  useEffect(() => {
    if (map && plan) corridor.current?.paint(layer, hour.current);
  }, [map, plan, layer, hour]);

  useEffect(() => {
    if (!map || !main) return;
    const added = addTruck(map, main, hour.current);
    truck.current = added;
    // One route's only, so labels of three routes don't cover each other.
    const stops = addRestStopMarkers(map, main);
    return () => {
      truck.current = null;
      added.remove();
      for (const marker of stops) marker.remove();
    };
  }, [map, main, hour]);

  useEffect(() => {
    if (!map) return;
    showRoutes(map, options, selectedId, mainId);
    for (const [id, marker] of labels.current) {
      marker.getElement().ariaPressed = String(id === selectedId);
    }
  }, [map, options, selectedId, mainId]);

  useEffect(() => {
    if (!map) return;
    showCheckpoints(map, (showDots && main?.checkpoints) || [], openCheckpoint);
  }, [map, main, showDots, openCheckpoint]);

  // Moves to all routes or the selected one, and finds room for their labels.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the last two change what is covered.
  useEffect(() => {
    if (!map || !main || editing) return;
    const order = [main, ...options.filter((option) => option !== main)];

    function arrange(project: (place: [number, number]) => [number, number]) {
      if (!map || !main) return;
      arrangeRouteLabels(order, labels.current, project, {
        free: grown(freeArea(map), -8),
        avoid: [
          ...coveredBoxes(map).map((box) => grown(box, 8)),
          ...restStopBoxes(main, project),
        ].map((box) => grown(box, 2)),
      });
    }
    function arrangeNow() {
      if (!map || map.isMoving()) return;
      arrange((place) => {
        const { x, y } = map.project(place);
        return [x, y];
      });
    }

    map.on("moveend", arrangeNow);
    const isNew =
      shown.current.options !== options || shown.current.selectedId !== selectedId;
    const camera =
      isNew || !shown.current.moved
        ? cameraFor(map, selectedId === null ? options : [main])
        : undefined;
    let release = () => {};
    if (camera?.center && camera.zoom !== undefined) {
      shown.current = { options, selectedId, moved: false };
      // For the view the map is moving to, so labels don't jump when it arrives.
      const scale = WORLD_PX * 2 ** camera.zoom;
      const middle = MercatorCoordinate.fromLngLat(camera.center);
      const { clientWidth, clientHeight } = map.getContainer();
      arrange((place) => {
        const { x, y } = MercatorCoordinate.fromLngLat(place);
        return [
          (x - middle.x) * scale + clientWidth / 2,
          (y - middle.y) * scale + clientHeight / 2,
        ];
      });
      release = moveTo(map, camera);
    } else {
      arrangeNow();
    }
    return () => {
      map.off("moveend", arrangeNow);
      release();
    };
  }, [map, main, options, selectedId, coveredBy, editing, size]);

  return (
    <Box
      component="section"
      aria-label="Map"
      className={[
        editing && "editing",
        coveredBy && "panel-open",
        selectedId !== null && "route-selected",
      ]
        .filter(Boolean)
        .join(" ")}
      sx={{
        position: "absolute",
        inset: 0,
        isolation: "isolate",
        // The credits stay above the bar with the slider.
        "& .maplibregl-ctrl-bottom-right": {
          bottom: plan && !editing ? { xs: 120, md: 84 } : 0,
        },
      }}
    >
      <Box ref={container} sx={{ height: "100%" }} />
      {failed && (
        <Alert
          severity="error"
          variant="filled"
          sx={{
            position: "absolute",
            bottom: 120,
            left: "50%",
            width: "max-content",
            maxWidth: "calc(100% - 32px)",
            translate: "-50% 0",
          }}
        >
          The map couldn't load. Refresh the page to try again.
        </Alert>
      )}
    </Box>
  );
}
