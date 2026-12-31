import {
  Alert,
  Box,
  Button,
  Collapse,
  List,
  ListItem,
  ListItemButton,
  Typography,
} from "@mui/material";
import { Fragment, useEffect, useRef } from "react";
import type { Checkpoint, RestStop, RouteOption } from "../../api/trips";
import { formatAmount, formatDuration, formatLocalTime } from "../../format";
import { CLEAR_OF_MAP } from "../../layout";
import { LevelDot } from "../risk/LevelDot";
import { levelOf } from "../risk/levels";

const HIDDEN = {
  position: "absolute",
  width: "1px",
  minWidth: 0,
  height: "1px",
  minHeight: 0,
  p: 0,
  overflow: "hidden",
  clipPath: "inset(50%)",
} as const;

interface Props {
  option: RouteOption;
  /** The index of the open Checkpoint. */
  open: number | null;
  onToggle: (index: number) => void;
}

export function CheckpointList({ option, open, onToggle }: Props) {
  const list = useRef<HTMLUListElement>(null);
  const openItem = useRef<HTMLLIElement>(null);
  const end = useRef<HTMLSpanElement>(null);

  // It may have been opened from the map, with its place in the list out of sight.
  useEffect(() => {
    if (open === null) return;
    openItem.current?.scrollIntoView({ block: "nearest" });
    list.current?.scrollIntoView({ block: "nearest" });
  }, [open]);

  return (
    <>
      <Button
        size="small"
        onClick={() => end.current?.focus()}
        // Only the keyboard needs it, so only the keyboard shows it.
        sx={{ m: 0.5, "&:not(:focus-visible)": HIDDEN }}
      >
        Skip Checkpoints
      </Button>
      <List
        ref={list}
        dense
        disablePadding
        aria-label={`Checkpoints on Route ${option.id}`}
        // A coast-to-coast route has over a hundred. The other routes stay in reach.
        sx={{
          maxHeight: { xs: "45svh", md: "50vh" },
          overflowY: "auto",
          ...CLEAR_OF_MAP,
        }}
      >
        {option.checkpoints.map((checkpoint, index) => (
          <Fragment key={checkpoint.mile}>
            <ListItem
              ref={index === open ? openItem : undefined}
              disablePadding
              divider
              sx={{ display: "block" }}
            >
              <CheckpointRow
                checkpoint={checkpoint}
                open={index === open}
                onToggle={() => onToggle(index)}
              />
            </ListItem>
            {restStopsAfter(option, index).map((stop) => (
              <RestStopRow key={stop.start} stop={stop} />
            ))}
          </Fragment>
        ))}
      </List>
      <span ref={end} tabIndex={-1} />
    </>
  );
}

/** The Rest Stops between this Checkpoint and the next one. */
function restStopsAfter({ checkpoints, rest_stops }: RouteOption, index: number) {
  const from = checkpoints[index]?.mile ?? 0;
  const to = checkpoints[index + 1]?.mile ?? Number.POSITIVE_INFINITY;
  return rest_stops.filter(({ mile }) => mile >= from && mile < to);
}

function RestStopRow({ stop }: { stop: RestStop }) {
  return (
    <ListItem divider sx={{ display: "block", px: 1.5, bgcolor: "action.hover" }}>
      <Typography variant="body2">
        Rest Stop, {formatDuration(stop.duration_seconds)} · Mile{" "}
        {Math.round(stop.mile)}
      </Typography>
      <Typography variant="caption" component="p" color="textSecondary">
        {formatLocalTime(stop.start, stop.time_zone)} to{" "}
        {formatLocalTime(stop.end, stop.time_zone)}
      </Typography>
      <Typography variant="caption" component="p" color="textSecondary">
        {stop.reason} ({stop.rule})
      </Typography>
    </ListItem>
  );
}

interface RowProps {
  checkpoint: Checkpoint;
  open: boolean;
  onToggle: () => void;
}

function CheckpointRow({ checkpoint, open, onToggle }: RowProps) {
  const level = levelOf(checkpoint.level);
  return (
    <>
      <ListItemButton aria-expanded={open} onClick={onToggle} sx={{ gap: 1, px: 1.5 }}>
        <LevelDot level={level} />
        <Box sx={{ flex: 1 }}>
          <Typography variant="body2">Mile {Math.round(checkpoint.mile)}</Typography>
          <Typography variant="caption" color="textSecondary">
            {formatLocalTime(checkpoint.arrival, checkpoint.time_zone)}
          </Typography>
        </Box>
        <Box sx={{ textAlign: "right" }}>
          <Typography variant="body2">{level.name}</Typography>
          {checkpoint.gust_warning && (
            <Typography variant="caption" color="warning">
              Gust warning
            </Typography>
          )}
        </Box>
      </ListItemButton>
      <Collapse in={open} unmountOnExit timeout={0}>
        <Details checkpoint={checkpoint} />
      </Collapse>
    </>
  );
}

function Details({ checkpoint }: { checkpoint: Checkpoint }) {
  const { gust_mph, gust_warning } = checkpoint;
  const readings = [
    ["Wind", formatAmount(checkpoint.wind_mph, "mph", 1)],
    ["Gusts", formatAmount(gust_mph, "mph", 1)],
    ["Rain", formatAmount(checkpoint.rain_in, "in/hr", 3)],
    ["Snow", formatAmount(checkpoint.snow_in, "in/hr", 3)],
  ];
  return (
    <Box sx={{ px: 1.5, pb: 1.5 }}>
      <Typography variant="body2" sx={{ mb: 1 }}>
        {checkpoint.reason}
      </Typography>
      <Box
        component="dl"
        sx={{ m: 0, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 1 }}
      >
        {readings.map(([name, value]) => (
          <div key={name}>
            <Typography component="dt" variant="caption" color="textSecondary">
              {name}
            </Typography>
            <Typography component="dd" variant="body2" sx={{ m: 0 }}>
              {value}
            </Typography>
          </div>
        ))}
      </Box>
      {gust_warning && (
        <Alert severity="warning" sx={{ mt: 1 }}>
          {gust_warning === "dangerous" ? "Dangerous" : "Strong"} gusts of{" "}
          {formatAmount(gust_mph, "mph", 1)}. Gusts don't change the Risk Level.
        </Alert>
      )}
    </Box>
  );
}
