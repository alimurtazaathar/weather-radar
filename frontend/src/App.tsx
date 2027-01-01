import { Box } from "@mui/material";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import type { HeatmapLayer } from "./api/trips";
import type { MapHandle } from "./features/map/MapView";
import { type PanelName, Results } from "./features/results/Results";
import { type PlannedTrip, TripForm } from "./features/trip/TripForm";

// The map library is large, so the rest of the page doesn't wait for it.
const MapView = lazy(() => import("./features/map/MapView"));

export function App() {
  const [trip, setTrip] = useState<PlannedTrip | null>(null);
  const [editing, setEditing] = useState(true);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [panel, setPanel] = useState<PanelName | null>(null);
  // An index into the Checkpoints of the selected route, or else the recommended one.
  const [openCheckpoint, setOpenCheckpoint] = useState<number | null>(null);
  const [layer, setLayer] = useState<HeatmapLayer>("risk");
  // Hours after departure. Not state, so dragging the slider renders nothing here.
  const hour = useRef(0);
  const map = useRef<MapHandle>(null);
  const form = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  // What appears takes the focus, so it is announced and comes next for the keyboard.
  useEffect(() => {
    if (!trip) return;
    const next = editing ? form.current : heading.current;
    next?.focus({ preventScroll: true });
  }, [trip, editing]);

  function showTrip(next: PlannedTrip | null) {
    hour.current = 0;
    setTrip(next);
    setEditing(next === null);
    setSelectedId(null);
    setPanel(null);
    setOpenCheckpoint(null);
  }

  // Choosing the highlighted route again shows all routes equally.
  function select(id: number) {
    setSelectedId((current) => (current === id ? null : id));
    setOpenCheckpoint(null);
  }

  const showPanel = useCallback((next: PanelName | null) => {
    setPanel(next);
    setOpenCheckpoint(null);
  }, []);

  function openOnMap(index: number) {
    setPanel("checkpoints");
    setOpenCheckpoint(index);
  }

  return (
    <Box
      component="main"
      sx={{ position: "relative", height: "100dvh", overflow: "hidden" }}
    >
      <Box
        ref={form}
        tabIndex={-1}
        sx={{
          position: "absolute",
          inset: 0,
          zIndex: 1,
          display: "grid",
          gridTemplateRows: "minmax(0, 1fr)",
          placeItems: "center",
          p: { xs: 1, md: 2 },
          pb: 4,
          outline: "none",
          // The map around the form can be dragged.
          pointerEvents: "none",
        }}
      >
        <TripForm
          hidden={!editing}
          onPlan={showTrip}
          onCancel={trip ? () => setEditing(false) : null}
        />
      </Box>
      {trip && (
        <Results
          trip={trip}
          heading={heading}
          hidden={editing}
          onEdit={() => setEditing(true)}
          selectedId={selectedId}
          onSelect={select}
          panel={panel}
          onPanelChange={showPanel}
          openCheckpoint={openCheckpoint}
          onToggleCheckpoint={(index) =>
            setOpenCheckpoint((current) => (current === index ? null : index))
          }
          layer={layer}
          onLayerChange={setLayer}
          onHourChange={(next) => {
            hour.current = next;
            map.current?.repaint();
          }}
        />
      )}
      <Suspense>
        <MapView
          ref={map}
          plan={trip?.plan ?? null}
          selectedId={selectedId}
          onSelect={select}
          showCheckpoints={panel === "checkpoints"}
          openCheckpoint={openCheckpoint}
          onOpenCheckpoint={openOnMap}
          layer={layer}
          hour={hour}
          coveredBy={panel}
          editing={editing}
        />
      </Suspense>
    </Box>
  );
}
