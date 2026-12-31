import { Paper, Typography } from "@mui/material";
import { LevelDot } from "./LevelDot";
import { LEVELS, UNKNOWN } from "./levels";

export function RiskLegend() {
  return (
    <Paper
      component="ul"
      aria-label="Risk Levels"
      sx={{
        position: "absolute",
        top: 8,
        left: 8,
        maxWidth: "calc(100% - 16px)",
        m: 0,
        px: 1.25,
        py: 0.75,
        display: "flex",
        // One row at the top of a phone's small map.
        flexDirection: { xs: "row", md: "column" },
        flexWrap: "wrap",
        columnGap: 1.5,
        rowGap: 0.25,
        listStyle: "none",
      }}
    >
      {[...LEVELS, UNKNOWN].map((level) => (
        <Typography
          key={level.id}
          component="li"
          variant="caption"
          sx={{ display: "flex", alignItems: "center", gap: 0.75 }}
        >
          <LevelDot level={level} />
          {level.name}
        </Typography>
      ))}
    </Paper>
  );
}
