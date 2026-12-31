import { Box, Typography } from "@mui/material";
import { lazy, Suspense } from "react";
import { StatusLine } from "./features/status/StatusLine";

// The map library is large, so the rest of the page doesn't wait for it.
const MapView = lazy(() => import("./features/map/MapView"));

export function App() {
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
      <Box component="main" sx={{ flex: 1, minHeight: 0 }}>
        <Suspense fallback={null}>
          <MapView />
        </Suspense>
      </Box>
    </Box>
  );
}
