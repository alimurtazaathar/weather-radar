import { Box, Stack, Typography } from "@mui/material";
import { Panel } from "../../components/Panel";
import { RouteNumber } from "../../components/RouteNumber";
import { formatDuration, formatLocalTime, formatMiles } from "../../format";
import { LevelSwatch, levelFill } from "../risk/LevelSwatch";
import { WORST_FIRST } from "../risk/levels";
import type { PlannedTrip } from "../trip/TripForm";
import { DangerNotes } from "./DangerNotes";
import { RouteTags } from "./RouteTags";
import {
  comparisonText,
  recommendationText,
  recommended,
  restStopText,
} from "./reasons";

interface Props {
  trip: PlannedTrip;
  route: PlannedTrip["plan"]["options"][number];
  onClose: () => void;
}

export function WhyPanel({ trip, route, onClose }: Props) {
  const { plan, restStops } = trip;
  const best = recommended(plan);
  const { miles } = route.risk;
  const others = plan.options.filter((option) => option !== best);
  const gusty = route.checkpoints.filter(({ gust_warning }) => gust_warning).length;
  return (
    <Panel
      title={route === best ? `Why Route ${route.id}` : `Why not Route ${route.id}`}
      onClose={onClose}
    >
      <Stack spacing={1.25}>
        <RouteTags option={route} />
        <Typography>
          {route === best
            ? recommendationText(plan)
            : `Next to Route ${best.id}: ${comparisonText(route, best)}`}
        </Typography>
        <DangerNotes plan={plan} route={route} />
        {!plan.recommendation.safe_to_depart && (
          <Typography>
            Under 49 CFR 392.14, trucks must stop when conditions become too dangerous.
          </Typography>
        )}
        <Typography variant="body2">
          {formatDuration(route.driving_seconds)} driving over{" "}
          {formatMiles(route.distance_miles)}. {restStopText(route, restStops)} Arrives{" "}
          {formatLocalTime(route.arrival, plan.destination.time_zone)}.
        </Typography>
        {gusty > 0 && (
          <Typography variant="body2">
            Gust warning at {gusty} Checkpoint{gusty === 1 ? "" : "s"}.
          </Typography>
        )}
      </Stack>

      <Typography variant="h3" sx={{ mt: 2.5, mb: 1 }}>
        Miles at each Risk Level on Route {route.id}
      </Typography>
      <Box aria-hidden sx={{ display: "flex", gap: "3px", height: 16 }}>
        {WORST_FIRST.toReversed()
          .filter(({ id }) => miles[id] > 0)
          .map((level) => (
            <Box
              key={level.id}
              sx={{
                flex: `${miles[level.id]} 1 6px`,
                borderRadius: "3px",
                ...levelFill(level),
              }}
            />
          ))}
      </Box>
      <Box
        component="ul"
        aria-label={`Miles at each Risk Level on Route ${route.id}`}
        sx={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          columnGap: 3.5,
          rowGap: 0.5,
          mt: 1.25,
          mb: 0,
          p: 0,
          listStyle: "none",
        }}
      >
        {WORST_FIRST.map((level) => (
          <Box
            key={level.id}
            component="li"
            sx={{ display: "flex", alignItems: "center", gap: 1 }}
          >
            <LevelSwatch level={level} />
            {level.name}
            <Box component="b" sx={{ ml: "auto" }}>
              {formatMiles(miles[level.id])}
            </Box>
          </Box>
        ))}
      </Box>
      {miles.unknown > 0 && (
        <Typography variant="body2" color="textSecondary" sx={{ mt: 1.25 }}>
          Unknown miles have no forecast. They count as Severe when routes are compared.
        </Typography>
      )}

      {route === best && others.length > 0 && (
        <>
          <Typography variant="h3" sx={{ mt: 2.5, mb: 1 }}>
            The other {others.length === 1 ? "route" : "routes"}
          </Typography>
          <Stack spacing={1.5}>
            {others.map((other) => (
              <Stack key={other.id} direction="row" spacing={1.5}>
                <RouteNumber id={other.id} />
                <Stack spacing={1} sx={{ pt: 0.5 }}>
                  <Typography>{comparisonText(other, best)}</Typography>
                  <DangerNotes plan={plan} route={other} />
                </Stack>
              </Stack>
            ))}
          </Stack>
          <Typography variant="body2" color="textSecondary" sx={{ mt: 2 }}>
            Ranking: {plan.recommendation.reason}.
          </Typography>
        </>
      )}
      <Typography variant="body2" color="textSecondary" sx={{ mt: 1.5 }}>
        {restStops
          ? "Times are estimates that assume a rested solo driver and include Rest Stops."
          : "Times are estimates for nonstop driving by rested drivers, without Rest Stops."}{" "}
        Check your own remaining hours. Not legal advice.
      </Typography>
    </Panel>
  );
}
