import {
  Alert,
  Box,
  Button,
  FormControlLabel,
  FormLabel,
  LinearProgress,
  Stack,
  Switch,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { ApiError } from "../../api/client";
import { type Place, planTrip, type TripPlan } from "../../api/trips";
import { localInputValue } from "../../format";
import { PlaceField } from "./PlaceField";

const INTERVALS = [10, 25, 50];
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_DAYS_AHEAD = 7;

type Errors = Record<string, string>;

export interface PlannedTrip {
  origin: Place;
  destination: Place;
  /** Whether Rest Stops were asked for. */
  restStops: boolean;
  plan: TripPlan;
}

interface Props {
  /** Whether results are shown. */
  planned: boolean;
  /** Called with null when a new search starts. */
  onPlan: (trip: PlannedTrip | null) => void;
}

export function TripForm({ planned, onPlan }: Props) {
  const [origin, setOrigin] = useState<Place | null>(null);
  const [destination, setDestination] = useState<Place | null>(null);
  // Null means now, whenever the form is sent.
  const [departure, setDeparture] = useState<string | null>(null);
  const [load, setLoad] = useState("");
  const [emptyWeight, setEmptyWeight] = useState("35000");
  const [interval, setInterval] = useState(25);
  const [restStops, setRestStops] = useState(true);
  const [errors, setErrors] = useState<Errors>({});
  // Counts the times fields needed correcting.
  const [rejections, setRejections] = useState(0);
  const [failure, setFailure] = useState<ApiError | null>(null);
  const [planning, setPlanning] = useState(false);

  const form = useRef<HTMLFormElement>(null);
  const progress = useRef<HTMLDivElement>(null);

  // Takes the driver to the first field to correct, once it is marked.
  useEffect(() => {
    if (rejections === 0) return;
    form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
  }, [rejections]);

  // On a small screen it can be below the edge.
  useEffect(() => {
    if (planning || failure) progress.current?.scrollIntoView({ block: "nearest" });
  }, [planning, failure]);

  const now = new Date();
  const timeZone = origin?.time_zone;

  function edited(field: string) {
    if (field in errors) setErrors(({ [field]: _, ...rest }) => rest);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (planning) return;
    setFailure(null);
    const loadLb = pounds(load);
    const emptyWeightLb = pounds(emptyWeight);
    const missing: Errors = {
      ...(!origin && { origin: "Choose a place from the list." }),
      ...(!destination && { destination: "Choose a place from the list." }),
      ...(departure === "" && { departure: "Enter a date and time." }),
      ...(loadLb === null && { load_lb: "Enter whole pounds, or 0 if empty." }),
      ...(emptyWeightLb === null && { empty_weight_lb: "Enter whole pounds." }),
    };
    setErrors(missing);
    if (
      !origin ||
      !destination ||
      departure === "" ||
      loadLb === null ||
      emptyWeightLb === null
    ) {
      setRejections((count) => count + 1);
      return;
    }

    setPlanning(true);
    onPlan(null);
    try {
      const plan = await planTrip({
        origin: { lat: origin.lat, lon: origin.lon },
        destination: { lat: destination.lat, lon: destination.lon },
        departure: departure ?? localInputValue(new Date(), timeZone),
        load_lb: loadLb,
        empty_weight_lb: emptyWeightLb,
        checkpoint_interval_miles: interval,
        rest_stops: restStops,
      });
      onPlan({ origin, destination, restStops, plan });
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      setErrors(byField(error));
      if (error.code === "invalid_input") setRejections((count) => count + 1);
      else setFailure(error);
    } finally {
      setPlanning(false);
    }
  }

  return (
    <Stack
      ref={form}
      component="form"
      aria-label="Trip"
      noValidate
      onSubmit={submit}
      spacing={2}
    >
      <PlaceField
        label="Origin"
        value={origin}
        error={errors.origin}
        onChange={(place) => {
          setOrigin(place);
          edited("origin");
        }}
      />
      <PlaceField
        label="Destination"
        value={destination}
        error={errors.destination}
        onChange={(place) => {
          setDestination(place);
          edited("destination");
        }}
      />
      <TextField
        label="Departure"
        type="datetime-local"
        value={departure ?? localInputValue(now, timeZone)}
        onChange={(event) => {
          setDeparture(event.target.value);
          edited("departure");
        }}
        error={Boolean(errors.departure)}
        helperText={
          errors.departure ??
          `${origin ? `${zoneName(now, origin.time_zone)} at the origin` : "Local time at the origin"}, up to ${MAX_DAYS_AHEAD} days ahead`
        }
        slotProps={{
          inputLabel: { shrink: true },
          htmlInput: {
            min: localInputValue(now, timeZone),
            max: localInputValue(
              new Date(now.getTime() + MAX_DAYS_AHEAD * DAY_MS),
              timeZone,
            ),
          },
        }}
      />
      <Stack direction="row" spacing={2}>
        <TextField
          fullWidth
          label="Load (lb)"
          value={load}
          onChange={(event) => {
            setLoad(event.target.value);
            edited("load_lb");
          }}
          error={Boolean(errors.load_lb)}
          helperText={errors.load_lb ?? "Cargo only"}
          slotProps={{ htmlInput: { inputMode: "numeric" } }}
        />
        <TextField
          fullWidth
          label="Empty truck (lb)"
          value={emptyWeight}
          onChange={(event) => {
            setEmptyWeight(event.target.value);
            edited("empty_weight_lb");
            edited("load_lb");
          }}
          error={Boolean(errors.empty_weight_lb)}
          helperText={errors.empty_weight_lb ?? "Truck and trailer"}
          slotProps={{ htmlInput: { inputMode: "numeric" } }}
        />
      </Stack>
      <Stack
        direction="row"
        sx={{ alignItems: "center", justifyContent: "space-between" }}
      >
        <FormLabel id="interval-label">Checkpoint every</FormLabel>
        <ToggleButtonGroup
          exclusive
          size="small"
          color="primary"
          aria-labelledby="interval-label"
          value={interval}
          onChange={(_, next: number | null) => next && setInterval(next)}
        >
          {INTERVALS.map((miles) => (
            <ToggleButton key={miles} value={miles}>
              {miles} mi
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
      </Stack>
      <FormControlLabel
        control={
          <Switch
            checked={restStops}
            onChange={(event) => setRestStops(event.target.checked)}
          />
        }
        label="Rest Stops for a solo driver"
        sx={{ minHeight: 44 }}
      />
      <Button type="submit" variant="contained" size="large" disabled={planning}>
        Find routes
      </Button>
      <Box ref={progress} aria-live="polite" sx={{ scrollMarginBottom: 16 }}>
        {planning && (
          <>
            <LinearProgress aria-label="Finding routes" />
            <Typography variant="body2" color="textSecondary" sx={{ mt: 1 }}>
              Finding truck routes and checking the weather. A long trip can take up to
              a minute.
            </Typography>
          </>
        )}
        {failure && (
          <Alert
            severity="error"
            action={
              failure.code !== "no_route" && (
                <Button type="submit" color="inherit" size="small">
                  Retry
                </Button>
              )
            }
          >
            {failure.message}
          </Alert>
        )}
      </Box>
      {!planned && !planning && !failure && (
        <Typography variant="body2" color="textSecondary">
          Compares up to three truck routes by the weather forecast for when the truck
          gets to each place, and recommends the safest.
        </Typography>
      )}
    </Stack>
  );
}

function pounds(text: string): number | null {
  const digits = text.replace(/[,\s]/g, "");
  return /^\d+$/.test(digits) ? Number(digits) : null;
}

/** Errors can name part of a place, such as `origin.lat`; the form shows them on it. */
function byField({ fields }: ApiError): Errors {
  return Object.fromEntries(
    Object.entries(fields).map(([name, messages]) => [
      name.split(".")[0],
      messages.join(" "),
    ]),
  );
}

function zoneName(moment: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    timeZoneName: "long",
  }).formatToParts(moment);
  return parts.find(({ type }) => type === "timeZoneName")?.value ?? timeZone;
}
