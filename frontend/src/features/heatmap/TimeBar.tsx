import {
  Box,
  Paper,
  Slider,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import { useState } from "react";
import type { HeatmapLayer, TripPlan } from "../../api/trips";
import { formatLocalTime } from "../../format";
import { HOURS } from "./heatField";
import { LAYERS } from "./layers";

const MILES_PER_DEGREE = 69.1;
const MARKS = [0, 12, 24, 36, 48].map((hour) => ({
  value: hour * 60,
  label: hour === 0 ? "Departure" : `+${hour} h`,
}));

interface Props {
  plan: TripPlan;
  layer: HeatmapLayer;
  onLayerChange: (layer: HeatmapLayer) => void;
  /** Hours from departure, called many times a second while dragging. */
  onHourChange: (hour: number) => void;
}

/** Keeps the time to itself, so dragging redraws nothing else on the page. */
export function TimeBar({ plan, layer, onLayerChange, onHourChange }: Props) {
  const [minutes, setMinutes] = useState(0);
  const cellMiles = Math.round(plan.heatmap.cell_degrees * MILES_PER_DEGREE);

  function timeAfter(passed: number): string {
    const moment = new Date(Date.parse(plan.departure) + passed * 60_000);
    return formatLocalTime(moment.toISOString(), plan.origin.time_zone);
  }

  return (
    <Paper
      component="section"
      aria-label="Weather over time"
      square
      sx={{ px: { xs: 2, md: 3 }, pt: 1 }}
    >
      <Box
        sx={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          columnGap: 2,
          rowGap: 0.5,
        }}
      >
        <ToggleButtonGroup
          exclusive
          size="small"
          color="primary"
          aria-label="Weather shown"
          value={layer}
          onChange={(_, next: HeatmapLayer | null) => next && onLayerChange(next)}
        >
          {LAYERS.map(({ id, name }) => (
            <ToggleButton
              key={id}
              value={id}
              sx={{ px: 1.25, py: 0.25, textTransform: "none" }}
            >
              {name}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
        <Typography variant="body2" sx={{ fontVariantNumeric: "tabular-nums" }}>
          {timeAfter(minutes)}
        </Typography>
        <Typography variant="caption" color="textSecondary" sx={{ ml: { md: "auto" } }}>
          Forecast cells up to {cellMiles} mi wide
        </Typography>
      </Box>
      <Box sx={{ px: 3 }}>
        <Slider
          size="small"
          aria-label="Time after departure"
          value={minutes}
          max={HOURS * 60}
          step={10}
          // Page Up, Page Down and Shift with an arrow move by three hours.
          shiftStep={180}
          marks={MARKS}
          getAriaValueText={timeAfter}
          onChange={(_, next) => {
            setMinutes(next);
            onHourChange(next / 60);
          }}
          sx={{
            display: "block",
            mb: 3,
            "& .MuiSlider-thumb, & .MuiSlider-track": { transition: "none" },
          }}
        />
      </Box>
    </Paper>
  );
}
