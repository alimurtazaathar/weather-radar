import { Typography } from "@mui/material";
import type { RouteOption, TripPlan } from "../../api/trips";
import { dangerText } from "./dangerText";

interface Props {
  plan: TripPlan;
  route: RouteOption;
  /** Shows only the first stretch and how many more there are. */
  brief?: boolean;
}

/** A warning for each stretch with No Travel miles. */
export function DangerNotes({ plan, route, brief = false }: Props) {
  const shown = brief ? route.no_travel.slice(0, 1) : route.no_travel;
  const hidden = route.no_travel.length - shown.length;
  return shown.map((stretch) => (
    <Typography
      key={stretch.from.mile}
      sx={{
        px: { xs: 1.25, md: 1.75 },
        py: { xs: 0.75, md: 1.25 },
        border: "2px solid",
        borderColor: "error.main",
        borderRadius: 1,
        bgcolor: "background.paper",
        color: "error.dark",
        fontSize: { xs: "0.9375rem", md: "1rem" },
        lineHeight: 1.35,
      }}
    >
      <strong>Don't drive this stretch.</strong> {dangerText(stretch, route, plan)}
      {hidden > 0 &&
        ` There ${hidden === 1 ? "is 1 more stretch" : `are ${hidden} more stretches`} like it.`}
    </Typography>
  ));
}
