import {
  Alert,
  Box,
  Card,
  CardActionArea,
  Chip,
  Stack,
  Typography,
} from "@mui/material";
import type { RouteOption } from "../../api/trips";
import { formatDuration, formatLocalTime, formatMiles } from "../../format";
import type { PlannedTrip } from "../trip/TripForm";

const WANTED = 3;

interface Props {
  trip: PlannedTrip;
  selectedId: number | null;
  onSelect: (id: number) => void;
}

export function RouteCards({ trip, selectedId, onSelect }: Props) {
  const { options, destination } = trip.plan;
  return (
    <Stack component="section" aria-label="Route Options" spacing={1.5}>
      <Box>
        <Typography component="h2" variant="subtitle1">
          {trip.origin.name} to {trip.destination.name}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          Estimates for driving only, without Rest Stops
        </Typography>
      </Box>
      {options.length < WANTED && (
        <Alert severity="info">
          Only {options.length} distinct route{options.length === 1 ? "" : "s"} found
          for this trip.
        </Alert>
      )}
      {options.map((option) => (
        <RouteCard
          key={option.id}
          option={option}
          timeZone={destination.time_zone}
          selected={option.id === selectedId}
          faded={selectedId !== null && option.id !== selectedId}
          onSelect={() => onSelect(option.id)}
        />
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
}

function RouteCard({ option, timeZone, selected, faded, onSelect }: CardProps) {
  return (
    <Card
      variant="outlined"
      sx={{
        flexShrink: 0,
        borderColor: selected ? "primary.main" : undefined,
        opacity: faded ? 0.65 : 1,
      }}
    >
      <CardActionArea aria-pressed={selected} onClick={onSelect} sx={{ p: 1.5 }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
          <Typography component="h3" variant="subtitle1">
            Route {option.id}
          </Typography>
          {option.long_detour && (
            <Chip size="small" color="warning" variant="outlined" label="Long Detour" />
          )}
          {option.generated && (
            <Chip size="small" variant="outlined" label="Generated" />
          )}
        </Stack>
        <Typography>
          {formatDuration(option.driving_seconds)} ·{" "}
          {formatMiles(option.distance_miles)}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          Arrives {formatLocalTime(option.arrival, timeZone)}
        </Typography>
      </CardActionArea>
    </Card>
  );
}
