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
        // Over a large map. A phone has it last, so its size moves no controls.
        position: { md: "absolute" },
        borderRadius: { xs: 0, md: 1 },
        border: { md: 1 },
        borderBottom: 1,
        borderColor: { xs: "divider", md: "divider" },
        top: 8,
        left: 8,
        px: { xs: 2, md: 1.25 },
        py: { xs: 1, md: 0.75 },
      }}
    >
      <Typography
        component="h2"
        variant="caption"
        // The buttons just above say the same on a phone.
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
          display: "grid",
          gridTemplateColumns: { xs: "repeat(3, 1fr)", md: "1fr" },
          columnGap: 1,
          rowGap: { xs: 0.5, md: 0.25 },
          listStyle: "none",
        }}
      >
        {[...LEVELS, UNKNOWN].map((level) => (
          <Typography
            key={level.id}
            component="li"
            variant="caption"
            sx={{
              display: "flex",
              flexWrap: { xs: "wrap", md: "nowrap" },
              alignItems: "center",
              alignContent: "start",
              columnGap: 0.75,
              lineHeight: 1.4,
            }}
          >
            <LevelDot level={level} />
            {level.name}
            {range && level.id !== "unknown" && (
              <Box
                component="span"
                sx={{
                  // On its own line below the name on a phone.
                  flexBasis: { xs: "100%", md: "auto" },
                  ml: { md: "auto" },
                  pl: { xs: 2.25, md: 1.5 },
                  color: "text.secondary",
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
