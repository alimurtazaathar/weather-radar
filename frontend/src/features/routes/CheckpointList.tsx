import {
  Alert,
  Box,
  Collapse,
  List,
  ListItem,
  ListItemButton,
  Typography,
} from "@mui/material";
import { useEffect, useRef } from "react";
import type { Checkpoint, RouteOption } from "../../api/trips";
import { formatAmount, formatLocalTime } from "../../format";
import { LevelDot } from "../risk/LevelDot";
import { levelOf } from "../risk/levels";

interface Props {
  option: RouteOption;
  /** The index of the open Checkpoint. */
  open: number | null;
  onToggle: (index: number) => void;
}

export function CheckpointList({ option, open, onToggle }: Props) {
  const openItem = useRef<HTMLLIElement>(null);

  // It may have been opened from the map, with its place in the list out of sight.
  useEffect(() => {
    if (open !== null) openItem.current?.scrollIntoView({ block: "nearest" });
  }, [open]);

  return (
    <List dense disablePadding aria-label={`Checkpoints on Route ${option.id}`}>
      {option.checkpoints.map((checkpoint, index) => (
        <ListItem
          key={checkpoint.mile}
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
      ))}
    </List>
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
