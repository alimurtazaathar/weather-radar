import { Box, Paper, Typography } from "@mui/material";
import type { Heatmap, HeatmapLayer } from "../../api/trips";
import { LAYERS } from "../heatmap/layers";
import { LevelDot } from "./LevelDot";
import { LEVELS, UNKNOWN } from "./levels";

interface Props {
  layer: HeatmapLayer;
  ranges: Heatmap["legend"];
}

/** The routes always show overall risk, in the same colors as the weather. */
export function RiskLegend({ layer, ranges }: Props) {
  const name = LAYERS.find(({ id }) => id === layer)?.name;
  const range = layer === "risk" ? null : ranges[layer];
  return (
    <Paper
      sx={{
        // Below a phone's small map, over a larger one.
        position: { md: "absolute" },
        borderRadius: { xs: 0, md: 1 },
        top: 8,
        left: 8,
        px: 1.25,
        py: 0.75,
      }}
    >
      <Typography
        component="h2"
        variant="caption"
        // The buttons just below say the same on a phone.
        sx={{ fontWeight: 700, display: { xs: "none", md: "block" } }}
      >
        {name}
      </Typography>
      <Box
        component="ul"
        aria-label={`${name} levels`}
        sx={{
          m: 0,
          p: 0,
          display: "flex",
          flexDirection: { xs: "row", md: "column" },
          flexWrap: "wrap",
          columnGap: 1.5,
          rowGap: 0.25,
          listStyle: "none",
        }}
      >
        {[...LEVELS, UNKNOWN].map((level) => (
          <Typography
            key={level.id}
            component="li"
            variant="caption"
            sx={{ display: "flex", alignItems: "center", gap: 0.75 }}
          >
            <LevelDot level={level} />
            {level.name}
            {range && level.id !== "unknown" && (
              <Box
                component="span"
                sx={{
                  display: { xs: "none", md: "inline" },
                  ml: "auto",
                  pl: 1.5,
                  opacity: 0.75,
                }}
              >
                {range[level.id] ?? "not with this Load"}
              </Box>
            )}
          </Typography>
        ))}
      </Box>
    </Paper>
  );
}
