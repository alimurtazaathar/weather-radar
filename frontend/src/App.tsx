import { Box, Stack, type Theme, Typography, useMediaQuery } from "@mui/material";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { RouteCards } from "./features/routes/RouteCards";
import { StatusLine } from "./features/status/StatusLine";
import { type PlannedTrip, TripForm } from "./features/trip/TripForm";
import { CLEAR_OF_MAP } from "./layout";

// The map library is large, so the rest of the page doesn't wait for it.
const MapView = lazy(() => import("./features/map/MapView"));

export function App() {
  const [trip, setTrip] = useState<PlannedTrip | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  // An index into the selected route's Checkpoints.
  const [openCheckpoint, setOpenCheckpoint] = useState<number | null>(null);
  const main = useRef<HTMLElement>(null);
  const form = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const wide = useMediaQuery<Theme>((theme) => theme.breakpoints.up("md"));
  const latestWide = useRef(wide);

  useEffect(() => {
    latestWide.current = wide;
  }, [wide]);

  // Results take the focus, so they are announced and come next for the keyboard.
  useEffect(() => {
    if (!trip) return;
    const start = latestWide.current ? heading.current : main.current;
    start?.scrollIntoView({ block: "start" });
    heading.current?.focus({ preventScroll: true });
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

  function changeTrip() {
    form.current?.scrollIntoView({ block: "start" });
    form.current?.focus({ preventScroll: true });
  }

  return (
    <Box
      sx={{
        height: { md: "100dvh" },
        minHeight: "100dvh",
        display: "flex",
        flexDirection: "column",
      }}
    >
      <Box
        component="header"
        sx={{
          px: 2,
          py: 1,
          display: "flex",
          alignItems: "baseline",
          justifyContent: "space-between",
          columnGap: 2,
          borderBottom: 1,
          borderColor: "divider",
        }}
      >
        <Typography
          component="h1"
          variant="h6"
          sx={{ fontSize: { xs: "0.9375rem", md: "1.25rem" } }}
        >
          Weather-Aware Truck Routing
        </Typography>
        <StatusLine />
      </Box>
      <Box
        component="main"
        ref={main}
        sx={{
          flex: 1,
          minHeight: 0,
          display: "flex",
          flexDirection: { xs: "column", md: "row" },
        }}
      >
        <Stack
          spacing={3}
          sx={{
            // Phones show the map first.
            order: { xs: 1, md: 0 },
            flexShrink: 0,
            width: { md: 400 },
            p: 2,
            overflowY: { md: "auto" },
            borderRight: { md: 1 },
            borderColor: { md: "divider" },
          }}
        >
          <Box
            ref={form}
            tabIndex={-1}
            // Below the results on a phone, so they come right after the map.
            sx={{ order: { xs: 1, md: 0 }, outline: "none", ...CLEAR_OF_MAP }}
          >
            <TripForm planned={trip !== null} onPlan={showTrip} />
          </Box>
          {trip && (
            <RouteCards
              trip={trip}
              heading={heading}
              onChangeTrip={changeTrip}
              selectedId={selectedId}
              onSelect={select}
              openCheckpoint={openCheckpoint}
              onToggleCheckpoint={toggleCheckpoint}
            />
          )}
        </Stack>
        <Suspense fallback={<Box sx={{ flex: { md: 1 }, height: { xs: "30svh" } }} />}>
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
  );
}
