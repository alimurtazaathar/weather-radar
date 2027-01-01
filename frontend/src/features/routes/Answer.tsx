import { Box, Button, Stack, Typography } from "@mui/material";
import type { Ref } from "react";
import type { RouteOption } from "../../api/trips";
import { SignButton } from "../../components/Sign";
import { formatDuration, formatMiles } from "../../format";
import type { PlannedTrip } from "../trip/TripForm";
import { DangerNotes } from "./DangerNotes";
import {
  comparisonText,
  recommendationText,
  recommended,
  restStopText,
  totalSeconds,
} from "./reasons";

interface Props {
  trip: PlannedTrip;
  selected: RouteOption | null;
  /** Shows the headline only, as a panel needs the room. */
  short: boolean;
  heading: Ref<HTMLHeadingElement>;
  onShowAll: () => void;
  onEdit: () => void;
}

/** The trip and which route to take, always naming the recommended one. */
export function Answer({ trip, selected, short, heading, onShowAll, onEdit }: Props) {
  const { plan, origin, destination, loadLb, restStops } = trip;
  const best = recommended(plan);
  const safe = plan.recommendation.safe_to_depart;
  const other = selected !== null && selected !== best ? selected : null;
  const route = other ?? best;
  const departure = new Date(plan.departure).toLocaleString("en-US", {
    timeZone: plan.origin.time_zone,
    weekday: "long",
    hour: "numeric",
    minute: "2-digit",
  });
  return (
    <>
      <Box
        sx={{
          // A phone needs the room while a panel is open.
          display: { xs: short ? "none" : "flex", md: "flex" },
          justifyContent: "space-between",
          alignItems: "center",
          gap: 2,
        }}
      >
        <Box sx={{ minWidth: 0 }}>
          <Typography
            sx={{
              display: "-webkit-box",
              WebkitLineClamp: 2,
              WebkitBoxOrient: "vertical",
              overflow: "hidden",
              fontSize: { xs: "1.0625rem", md: "1.375rem" },
              fontWeight: 600,
              lineHeight: 1.2,
            }}
          >
            {origin.name} to {destination.name}
          </Typography>
          <Typography
            sx={{
              color: "var(--quiet)",
              fontSize: { xs: "0.9375rem", md: "1rem" },
              lineHeight: 1.3,
            }}
          >
            {departure}, {loadLb.toLocaleString("en-US")} lb
          </Typography>
        </Box>
        <SignButton onClick={onEdit}>Edit</SignButton>
      </Box>
      <Typography
        ref={heading}
        tabIndex={-1}
        variant="h1"
        sx={{
          mt: short ? { xs: 0.25, md: 1.5 } : { xs: 0.75, md: 2.5 },
          fontSize: short
            ? { xs: "1.5rem", md: "2.25rem" }
            : { xs: "2rem", md: "3.25rem" },
          outline: "none",
        }}
      >
        {!safe
          ? "Don't drive now"
          : other
            ? `Route ${other.id}`
            : `Take Route ${best.id}`}
      </Typography>
      {!short && (
        <Stack
          spacing={1}
          sx={{ mt: { xs: 0.5, md: 1 }, fontSize: { xs: "1rem", md: "1.125rem" } }}
        >
          <Box sx={{ lineHeight: 1.36 }}>
            {other
              ? `${safe ? "" : `Route ${other.id}: `}${comparisonText(other, best)}`
              : recommendationText(plan)}
          </Box>
          {other && <DangerNotes plan={plan} route={other} brief />}
          <Box
            sx={{
              // A warning leaves no room for it on a phone. "Why not" has it too.
              display: {
                xs: other && other.no_travel.length > 0 ? "none" : "block",
                md: "block",
              },
              color: "var(--quiet)",
              fontSize: { xs: "0.9375rem", md: "1rem" },
              lineHeight: 1.3,
            }}
          >
            {formatDuration(totalSeconds(route))}, {formatMiles(route.distance_miles)}.{" "}
            {restStopText(route, restStops)}
          </Box>
        </Stack>
      )}
      {!short && selected && (
        <Box
          sx={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            columnGap: 1.5,
          }}
        >
          {other && (
            <b>
              {safe
                ? `We recommend Route ${best.id}, not this one.`
                : `Route ${best.id} is the least dangerous.`}
            </b>
          )}
          <Button
            color="inherit"
            onClick={onShowAll}
            sx={{
              px: 0,
              minWidth: 44,
              textDecoration: "underline",
              textUnderlineOffset: 4,
            }}
          >
            Show all
          </Button>
        </Box>
      )}
    </>
  );
}
