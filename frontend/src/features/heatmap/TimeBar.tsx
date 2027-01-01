import { Box, Slider } from "@mui/material";
import { useState } from "react";
import type { TripPlan } from "../../api/trips";
import { formatDayTime, formatLocalTime } from "../../format";
import { COLORS } from "../../theme";
import { HOURS } from "./heatField";

const MARKS = [12, 24, 36].map((hour) => ({ value: hour * 60 }));
const GREY = "#8d9490";

interface Props {
  plan: TripPlan;
  /** Hours from departure, called many times a second while dragging. */
  onHourChange: (hour: number) => void;
}

/** Keeps the time to itself, so dragging redraws nothing else on the page. */
export function TimeBar({ plan, onHourChange }: Props) {
  const [minutes, setMinutes] = useState(0);
  const { time_zone } = plan.origin;
  const after = (passed: number) =>
    new Date(Date.parse(plan.departure) + passed * 60_000).toISOString();

  return (
    <Box
      component="section"
      aria-label="Weather over time"
      sx={{
        display: "flex",
        alignItems: "center",
        gap: { xs: 2.5, md: 4 },
        height: { xs: 60, md: 72 },
        px: { xs: 2, md: 4 },
        fontSize: { xs: "0.9375rem", md: "1.25rem" },
        fontWeight: 700,
        whiteSpace: "nowrap",
      }}
    >
      {/* As wide as the longest time, so the slider stays still. */}
      <Box sx={{ minWidth: "8.4em" }}>{formatDayTime(after(minutes), time_zone)}</Box>
      <Slider
        aria-label="Time after departure"
        value={minutes}
        max={HOURS * 60}
        step={10}
        // Page Up, Page Down and Shift with an arrow move by three hours.
        shiftStep={180}
        track={false}
        marks={MARKS}
        getAriaValueText={(passed) => formatLocalTime(after(passed), time_zone)}
        onChange={(_, next) => {
          setMinutes(next);
          onHourChange(next / 60);
        }}
        sx={{
          flex: 1,
          height: 6,
          // Tall enough for a finger.
          py: "20px !important",
          "& .MuiSlider-rail": { bgcolor: GREY, opacity: 1 },
          "& .MuiSlider-mark": { width: 3, height: 14, bgcolor: GREY, opacity: 1 },
          "& .MuiSlider-thumb": {
            width: 30,
            height: 30,
            border: "3px solid #fff",
            bgcolor: COLORS.yellow,
            transition: "none",
            "&:hover": { boxShadow: "0 0 0 6px rgb(255 255 255 / 22%)" },
          },
        }}
      />
      <span>+{HOURS} h</span>
    </Box>
  );
}
