import {
  Alert,
  Box,
  Button,
  Card,
  CardActionArea,
  Chip,
  Stack,
  Typography,
} from "@mui/material";
import { type ReactNode, type Ref, useEffect, useRef } from "react";
import type { RouteOption } from "../../api/trips";
import { formatDuration, formatLocalTime, formatMiles } from "../../format";
import { CLEAR_OF_MAP } from "../../layout";
import { LevelDot } from "../risk/LevelDot";
import { LEVELS, UNKNOWN } from "../risk/levels";
import type { PlannedTrip } from "../trip/TripForm";
import { CheckpointList } from "./CheckpointList";
import { DontDepart, stretchText } from "./DontDepart";
import { isFaded } from "./selection";

const WANTED = 3;

interface Props {
  trip: PlannedTrip;
  heading: Ref<HTMLHeadingElement>;
  onChangeTrip: () => void;
  selectedId: number | null;
  onSelect: (id: number) => void;
  /** An index into the selected route's Checkpoints. */
  openCheckpoint: number | null;
  onToggleCheckpoint: (index: number) => void;
}

export function RouteCards({
  trip,
  heading,
  onChangeTrip,
  selectedId,
  onSelect,
  openCheckpoint,
  onToggleCheckpoint,
}: Props) {
  const { options, destination, recommendation } = trip.plan;
  const best = options.find(({ id }) => id === recommendation.option_id);
  const anyUnknown = options.some(({ risk }) => risk.miles.unknown > 0);
  return (
    <Stack component="section" aria-label="Route Options" spacing={1.5}>
      <Box>
        <Stack direction="row" spacing={1} sx={{ alignItems: "flex-start" }}>
          <Typography
            ref={heading}
            tabIndex={-1}
            component="h2"
            variant="subtitle1"
            sx={{ flex: 1, scrollMarginTop: 16, outline: "none" }}
          >
            {trip.origin.name} to {trip.destination.name}
          </Typography>
          <Button
            size="small"
            variant="outlined"
            onClick={onChangeTrip}
            sx={{ flexShrink: 0 }}
          >
            Change trip
          </Button>
        </Stack>
        {best && recommendation.safe_to_depart && (
          <Typography color="primary" sx={{ fontWeight: 600 }}>
            Safest choice: Route {best.id}
          </Typography>
        )}
        <Typography
          variant="caption"
          component="p"
          color="textSecondary"
          sx={{ mt: 0.5 }}
        >
          {trip.restStops
            ? "Times are estimates that assume a rested solo driver and include Rest Stops. Check your own remaining hours."
            : "Times are estimates for nonstop driving by rested drivers, without Rest Stops. Check your own remaining hours."}{" "}
          Not legal advice.
        </Typography>
      </Box>
      {best && !recommendation.safe_to_depart && <DontDepart leastDangerous={best} />}
      {options.length < WANTED && (
        <Alert severity="info">
          Only {options.length} distinct route{options.length === 1 ? "" : "s"} found
          for this trip.
        </Alert>
      )}
      {anyUnknown && (
        <Alert severity="warning">
          Some forecasts are missing. Unknown miles count as Severe when routes are
          compared.
        </Alert>
      )}
      <Typography variant="body2">Choose a route to see its Checkpoints.</Typography>
      {options.map((option) => (
        <RouteCard
          key={option.id}
          option={option}
          timeZone={destination.time_zone}
          selected={option.id === selectedId}
          faded={isFaded(option.id, selectedId)}
          onSelect={() => onSelect(option.id)}
          verdict={
            option === best
              ? {
                  label: recommendation.safe_to_depart
                    ? "Recommended"
                    : "Least dangerous",
                  reason: recommendation.reason,
                }
              : null
          }
        >
          {option.id === selectedId && (
            <CheckpointList
              option={option}
              open={openCheckpoint}
              onToggle={onToggleCheckpoint}
            />
          )}
        </RouteCard>
      ))}
    </Stack>
  );
}

interface CardProps {
  option: RouteOption;
  timeZone: string;
  selected: boolean;
  faded: boolean;
  onSelect: () => void;
  /** Set on the best route only. */
  verdict: { label: string; reason: string } | null;
  children: ReactNode;
}

function RouteCard({
  option,
  timeZone,
  selected,
  faded,
  onSelect,
  verdict,
  children,
}: CardProps) {
  const summary = useRef<HTMLButtonElement>(null);

  // It may have been chosen on the map, or moved when another route's list closed.
  useEffect(() => {
    if (selected) summary.current?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  const gusty = option.checkpoints.filter(({ gust_warning }) => gust_warning).length;
  return (
    <Card
      variant="outlined"
      sx={{
        flexShrink: 0,
        borderColor: selected ? "primary.main" : undefined,
        opacity: faded ? 0.8 : 1,
      }}
    >
      <CardActionArea
        ref={summary}
        aria-pressed={selected}
        onClick={onSelect}
        sx={{ p: 1.5, ...CLEAR_OF_MAP }}
      >
        <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
          <Typography component="h3" variant="subtitle1">
            Route {option.id}
          </Typography>
          {verdict && <Chip size="small" color="primary" label={verdict.label} />}
          {option.long_detour && (
            <Chip size="small" color="warning" variant="outlined" label="Long Detour" />
          )}
          {option.generated && (
            <Chip size="small" variant="outlined" label="Generated" />
          )}
        </Stack>
        {verdict && (
          <Typography variant="body2" color="primary">
            {verdict.reason}
          </Typography>
        )}
        <Typography sx={{ mt: 0.5, fontWeight: 600 }}>
          {formatDuration(option.driving_seconds)} driving ·{" "}
          {formatMiles(option.distance_miles)}
        </Typography>
        <Typography variant="body2">{restText(option)}</Typography>
        <Typography variant="body2" color="textSecondary">
          Arrives {formatLocalTime(option.arrival, timeZone)}
        </Typography>
        <MilesByLevel miles={option.risk.miles} />
        {option.no_travel.map((stretch) => (
          <Typography key={stretch.from.mile} variant="body2" sx={{ mt: 1 }}>
            No Travel: miles {stretchText(stretch)}
          </Typography>
        ))}
        {gusty > 0 && (
          <Typography variant="body2" sx={{ mt: 1 }}>
            Gust warning at {gusty} Checkpoint{gusty === 1 ? "" : "s"}
          </Typography>
        )}
      </CardActionArea>
      {children}
    </Card>
  );
}

function restText({ rest_seconds, rest_stops }: RouteOption): string {
  if (rest_stops.length === 0) return "No Rest Stops";
  const stops = `${rest_stops.length} Rest Stop${rest_stops.length === 1 ? "" : "s"}`;
  return `${formatDuration(rest_seconds)} resting · ${stops}`;
}

function MilesByLevel({ miles }: { miles: RouteOption["risk"]["miles"] }) {
  const shown = miles.unknown > 0 ? [...LEVELS, UNKNOWN] : LEVELS;
  return (
    <Box
      sx={{
        mt: 1,
        display: "grid",
        gridTemplateColumns: "1fr 1fr",
        columnGap: 3,
        rowGap: 0.25,
      }}
    >
      {shown.map((level) => (
        <Typography
          key={level.id}
          component="div"
          variant="body2"
          color={miles[level.id] > 0 ? "textPrimary" : "textSecondary"}
          sx={{ display: "flex", alignItems: "center", gap: 1 }}
        >
          <LevelDot level={level} />
          <span>{level.name}</span>
          <Box component="span" sx={{ ml: "auto" }}>
            {formatMiles(miles[level.id])}
          </Box>
        </Typography>
      ))}
    </Box>
  );
}
