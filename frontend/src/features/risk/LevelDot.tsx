import { Box } from "@mui/material";
import { type Level, UNKNOWN } from "./levels";

/** Always shown beside the level's name. */
export function LevelDot({ level }: { level: Level }) {
  return (
    <Box
      component="span"
      aria-hidden
      sx={{
        flexShrink: 0,
        width: 12,
        height: 12,
        borderRadius: "50%",
        border: "2px solid",
        borderColor: level.color,
        // Unknown is hollow here and dashed on the map.
        bgcolor: level === UNKNOWN ? "transparent" : level.color,
      }}
    />
  );
}
