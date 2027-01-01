import { Box, ToggleButton, ToggleButtonGroup, Typography } from "@mui/material";
import type { Hazard, Heatmap, HeatmapLayer } from "../../api/trips";
import { Panel } from "../../components/Panel";
import { LevelSwatch } from "../risk/LevelSwatch";
import { WORST_FIRST } from "../risk/levels";
import { LAYERS } from "./layers";

const MILES_PER_DEGREE = 69.1;

const NOTES: Record<HeatmapLayer, string> = {
  risk: "The worst of wind, rain and snow at each place. The routes always show this.",
  wind: "Limits for your Load.",
  rain: "The same limits for every Load. in/hr is inches an hour.",
  snow: "The same limits for every Load. in/hr is inches an hour.",
};

interface Props {
  heatmap: Heatmap;
  layer: HeatmapLayer;
  onLayerChange: (layer: HeatmapLayer) => void;
  onClose: () => void;
}

/** Chooses the weather on the map, and explains its colors. */
export function WeatherPanel({ heatmap, layer, onLayerChange, onClose }: Props) {
  const name = LAYERS.find(({ id }) => id === layer)?.name;
  const ranges = layer === "risk" ? null : heatmap.legend[layer satisfies Hazard];
  return (
    <Panel title="Weather on the map" onClose={onClose}>
      <ToggleButtonGroup
        exclusive
        fullWidth
        size="small"
        color="primary"
        aria-label="Weather shown"
        value={layer}
        onChange={(_, next: HeatmapLayer | null) => next && onLayerChange(next)}
      >
        {LAYERS.map(({ id, name }) => (
          <ToggleButton key={id} value={id}>
            {name}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
      <Box
        component="ul"
        aria-label={`${name} levels`}
        sx={{ display: "grid", gap: 0.75, mt: 2, mb: 0, p: 0, listStyle: "none" }}
      >
        {WORST_FIRST.map((level) => (
          <Box
            key={level.id}
            component="li"
            sx={{ display: "flex", alignItems: "center", gap: 1 }}
          >
            <LevelSwatch level={level} />
            {level.name}
            <Typography
              component="span"
              variant="body2"
              color="textSecondary"
              sx={{ ml: "auto" }}
            >
              {level.id === "unknown"
                ? "no forecast"
                : ranges && (ranges[level.id] ?? "not with this Load")}
            </Typography>
          </Box>
        ))}
      </Box>
      <Typography variant="body2" color="textSecondary" sx={{ mt: 1.5 }}>
        {NOTES[layer]} Each forecast covers a cell up to{" "}
        {Math.round(heatmap.cell_degrees * MILES_PER_DEGREE)} mi wide.
      </Typography>
    </Panel>
  );
}
