import { Autocomplete, Button, TextField } from "@mui/material";
import { useEffect, useState } from "react";
import { ApiError } from "../../api/client";
import { type Place, suggestPlaces } from "../../api/trips";

const DEBOUNCE_MS = 350;
const MIN_LETTERS = 3;

interface Props {
  label: string;
  value: Place | null;
  error?: string;
  onChange: (place: Place | null) => void;
}

export function PlaceField({ label, value, error, onChange }: Props) {
  const [text, setText] = useState("");
  const [places, setPlaces] = useState<Place[]>([]);
  const [searching, setSearching] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const failed = failure !== null;
  const [attempt, setAttempt] = useState(0);
  const [open, setOpen] = useState(false);

  const query = text.trim();
  const searchable = query.length >= MIN_LETTERS && query !== value?.name;

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new attempt repeats the search.
  useEffect(() => {
    setPlaces([]);
    setFailure(null);
    setSearching(searchable);
    if (!searchable) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      suggestPlaces(query, controller.signal)
        .then(setPlaces)
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          setFailure(
            error instanceof ApiError && error.code === "rate_limited"
              ? error.message
              : "Address search is unavailable.",
          );
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearching(false);
        });
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, searchable, attempt]);

  return (
    <Autocomplete
      options={places}
      value={value}
      inputValue={text}
      // A closed list leaves room for the failure message below the field.
      open={open && !failed}
      onOpen={() => setOpen(true)}
      onClose={() => setOpen(false)}
      // Typed text stays, so a failed search can be repeated.
      clearOnBlur={false}
      forcePopupIcon={false}
      slotProps={{
        clearIndicator: { sx: { "@media (pointer: coarse)": { p: 1.25, mr: -1 } } },
      }}
      loading={searching}
      loadingText="Searching…"
      noOptionsText={
        searchable ? "No matching places" : `Type at least ${MIN_LETTERS} letters`
      }
      // The server already matched them.
      filterOptions={(options) => options}
      getOptionLabel={(place) => place.name}
      getOptionKey={(place) => place.id}
      isOptionEqualToValue={(a, b) => a.id === b.id}
      onInputChange={(_, next, reason) => {
        // MUI resets the text when the choice below is dropped mid-typing.
        if (reason === "reset") return;
        setText(next);
        if (reason === "input" && value) onChange(null);
      }}
      onChange={(_, place) => onChange(place)}
      renderInput={(params) => (
        <TextField
          {...params}
          label={label}
          placeholder="City or address"
          error={Boolean(error) || failed}
          helperText={
            failed ? (
              <>
                {failure}{" "}
                <Button
                  size="small"
                  // Keep the cursor in the field, so the list opens there.
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    setAttempt(attempt + 1);
                    setOpen(true);
                  }}
                >
                  Search again
                </Button>
              </>
            ) : (
              error
            )
          }
        />
      )}
    />
  );
}
