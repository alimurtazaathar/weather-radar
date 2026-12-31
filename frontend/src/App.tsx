import { Box, Stack, Typography } from "@mui/material";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { RouteCards } from "./features/routes/RouteCards";
import { StatusLine } from "./features/status/StatusLine";
import { type PlannedTrip, TripForm } from "./features/trip/TripForm";

// The map library is large, so the rest of the page doesn't wait for it.
const MapView = lazy(() => import("./features/map/MapView"));

export function App() {
  const [trip, setTrip] = useState<PlannedTrip | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  // An index into the selected route's Checkpoints.
  const [openCheckpoint, setOpenCheckpoint] = useState<number | null>(null);
  const results = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (trip) results.current?.scrollIntoView({ block: "start" });
  }, [trip]);

  function showTrip(next: PlannedTrip | null) {
    setTrip(next);
    setSelectedId(null);
    setOpenCheckpoint(null);
  }

  // Choosing the highlighted route again shows all routes equally.
  function select(id: number) {
    setSelectedId((current) => (current === id ? null : id));
    setOpenCheckpoint(null);
  }

  function toggleCheckpoint(index: number) {
    setOpenCheckpoint((current) => (current === index ? null : index));
  }

  return (
    <Box sx={{ height: "100dvh", display: "flex", flexDirection: "column" }}>
      <Box
        component="header"
        sx={{
          px: 2,
          py: 1,
          display: "flex",
          flexWrap: "wrap",
          alignItems: "baseline",
          justifyContent: "space-between",
          columnGap: 2,
        }}
      >
        <Typography component="h1" variant="h6">
          Weather-Aware Truck Routing
        </Typography>
        <StatusLine />
      </Box>
      <Box
        component="main"
        sx={{
          flex: 1,
          minHeight: 0,
          display: "flex",
          // Phones show the map first.
          flexDirection: { xs: "column-reverse", md: "row" },
        }}
      >
        <Stack
          spacing={3}
          sx={{
            flex: { xs: 1, md: "none" },
            minHeight: 0,
            width: { md: 400 },
            p: 2,
            overflowY: "auto",
          }}
        >
          <TripForm onPlan={showTrip} />
          <div ref={results} aria-live="polite">
            {trip && (
              <RouteCards
                trip={trip}
                selectedId={selectedId}
                onSelect={select}
                openCheckpoint={openCheckpoint}
                onToggleCheckpoint={toggleCheckpoint}
              />
            )}
          </div>
        </Stack>
        <Box
          sx={{
            // The slider and legend need more room on a phone.
            flex: { xs: trip ? "0 0 58%" : "0 0 40%", md: 1 },
            minWidth: 0,
          }}
        >
          <Suspense fallback={null}>
            <MapView
              plan={trip?.plan ?? null}
              selectedId={selectedId}
              onSelect={select}
              openCheckpoint={openCheckpoint}
              onOpenCheckpoint={setOpenCheckpoint}
            />
          </Suspense>
        </Box>
      </Box>
    </Box>
  );
}
