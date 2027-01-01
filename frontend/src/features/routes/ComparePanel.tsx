import { Alert, Box, ButtonBase, Typography } from "@mui/material";
import type { RouteOption, TripPlan } from "../../api/trips";
import { Panel } from "../../components/Panel";
import { RouteNumber } from "../../components/RouteNumber";
import { formatDayTime, formatDuration, formatMiles, zoneName } from "../../format";
import { LevelSwatch } from "../risk/LevelSwatch";
import { WORST_FIRST } from "../risk/levels";
import { RouteTags } from "./RouteTags";
import { totalSeconds, verdict } from "./reasons";

const WANTED = 3;

interface Props {
  plan: TripPlan;
  selectedId: number | null;
  onSelect: (id: number) => void;
  onClose: () => void;
}

export function ComparePanel({ plan, selectedId, onSelect, onClose }: Props) {
  const { options, destination } = plan;
  const rested = options.some(({ rest_seconds }) => rest_seconds > 0);
  const zone = zoneName(options[0]?.arrival ?? plan.departure, destination.time_zone);
  const facts: [string, (option: RouteOption) => string][] = [
    ["Total time", (option) => formatDuration(totalSeconds(option))],
    ...(rested
      ? ([
          ["Driving", (option) => formatDuration(option.driving_seconds)],
          [
            "Resting",
            (option) =>
              option.rest_seconds > 0 ? formatDuration(option.rest_seconds) : "None",
          ],
        ] satisfies typeof facts)
      : []),
    [
      `Arrives (${zone})`,
      (option) => formatDayTime(option.arrival, destination.time_zone),
    ],
    ["Distance", (option) => formatMiles(option.distance_miles)],
    [
      "Gust warnings",
      (option) =>
        String(option.checkpoints.filter(({ gust_warning }) => gust_warning).length),
    ],
  ];
  return (
    <Panel
      title={options.length === 2 ? "Both routes" : `All ${options.length} routes`}
      onClose={onClose}
    >
      {options.length < WANTED && (
        <Alert severity="info" sx={{ mb: 1 }}>
          Only {options.length} distinct routes found for this trip.
        </Alert>
      )}
      <Box
        component="table"
        sx={{
          width: "100%",
          borderCollapse: "collapse",
          fontSize: { xs: "0.875rem", sm: "1rem" },
          lineHeight: 1.25,
          "& th, & td": {
            py: 0.75,
            pl: 1,
            borderBottom: 1,
            borderColor: "divider",
            textAlign: "right",
            fontWeight: 600,
          },
          "& thead :is(th, td)": { verticalAlign: "top" },
          "& tbody th": { pl: 0, textAlign: "left", fontWeight: 500 },
          "& .none": { color: "text.secondary", fontWeight: 500 },
        }}
      >
        <thead>
          <tr>
            <td />
            {options.map((option) => (
              <th key={option.id} scope="col">
                <ButtonBase
                  aria-label={`Route ${option.id}`}
                  aria-pressed={option.id === selectedId}
                  onClick={() => onSelect(option.id)}
                  sx={{
                    minWidth: 44,
                    minHeight: 44,
                    borderRadius: 1,
                    "&[aria-pressed=true]": { bgcolor: "#cfe5da" },
                    "&:hover": { bgcolor: "#e6f1ec" },
                  }}
                >
                  <RouteNumber id={option.id} />
                </ButtonBase>
                <Box sx={{ mb: 0.5 }}>{verdict(option, plan)}</Box>
                <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
                  <RouteTags option={option} />
                </Box>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {facts.map(([name, read]) => (
            <tr key={name}>
              <th scope="row">{name}</th>
              {options.map((option) => (
                <td key={option.id}>{read(option)}</td>
              ))}
            </tr>
          ))}
          {WORST_FIRST.map((level) => (
            <tr key={level.id}>
              <th scope="row">
                <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                  <LevelSwatch level={level} />
                  {level.name}
                </Box>
              </th>
              {options.map(({ id, risk }) => (
                <td key={id} className={risk.miles[level.id] > 0 ? undefined : "none"}>
                  {formatMiles(risk.miles[level.id])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </Box>
      <Typography variant="body2" color="textSecondary" sx={{ mt: 1.25 }}>
        Unknown miles have no forecast. They count as Severe when routes are compared.
      </Typography>
    </Panel>
  );
}
