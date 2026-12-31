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
      sx={{ px: 2, pt: 1, borderTop: 1, borderColor: "divider" }}
    >
      <Box
        sx={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          columnGap: 2,
          rowGap: 0.75,
        }}
      >
        <ToggleButtonGroup
          exclusive
          size="small"
          color="primary"
          aria-label="Weather shown"
          value={layer}
          sx={{ width: { xs: "100%", md: "auto" } }}
          onChange={(_, next: HeatmapLayer | null) => next && onLayerChange(next)}
        >
          {LAYERS.map(({ id, name }) => (
            <ToggleButton
              key={id}
              value={id}
              sx={{ px: 1.25, py: 0.25, flexGrow: 1, whiteSpace: "nowrap" }}
            >
              {name}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
        <Typography
          variant="body2"
          sx={{ fontWeight: 600, fontVariantNumeric: "tabular-nums" }}
        >
          {timeAfter(minutes)}
        </Typography>
        <Typography
          variant="caption"
          color="textSecondary"
          sx={{ ml: "auto", "&::first-letter": { textTransform: "uppercase" } }}
        >
          <Box component="span" sx={{ display: { xs: "none", sm: "inline" } }}>
            Forecast{" "}
          </Box>
          cells up to {cellMiles} mi wide
        </Typography>
      </Box>
      <Box sx={{ px: 1 }}>
        <Slider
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
            "& .MuiSlider-markLabel": { fontSize: { xs: "0.75rem", md: "0.875rem" } },
            // The outer labels line up with the ends of the slider.
            '& .MuiSlider-markLabel[data-index="0"]': { transform: "none", ml: -1 },
            '& .MuiSlider-markLabel[data-index="4"]': {
              transform: "translateX(-100%)",
              ml: 1,
            },
          }}
        />
      </Box>
    </Paper>
  );
}
