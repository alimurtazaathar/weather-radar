import { Alert, AlertTitle, Box } from "@mui/material";
import type { RouteOption } from "../../api/trips";
import { formatLocalTime } from "../../format";

export function DontDepart({ leastDangerous }: { leastDangerous: RouteOption }) {
  return (
    <Alert severity="error" variant="filled">
      <AlertTitle>Don't depart</AlertTitle>
      Every route has No Travel miles. Route {leastDangerous.id} is the least dangerous,
      but still has:
      <Box component="ul" sx={{ my: 0.5, pl: 2.5 }}>
        {leastDangerous.no_travel.map((stretch) => (
          <li key={stretch.from.mile}>Miles {stretchText(stretch)}</li>
        ))}
      </Box>
      Under 49 CFR 392.14, trucks must stop when conditions become too dangerous.
      Consider leaving at another time.
    </Alert>
  );
}

export function stretchText({ from, to }: RouteOption["no_travel"][number]): string {
  const [start, end] = [from, to].map(({ time, time_zone }) =>
    formatLocalTime(time, time_zone),
  );
  return `${Math.round(from.mile)} to ${Math.round(to.mile)}, ${start} to ${end}`;
}
