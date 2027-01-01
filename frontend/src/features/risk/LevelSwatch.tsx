import { Box } from "@mui/material";
import type { Level } from "./levels";

/** Always shown beside the level's name. */
export function LevelSwatch({ level }: { level: Level }) {
  return (
    <Box
      component="span"
      aria-hidden
      sx={{
        flexShrink: 0,
        display: "inline-block",
        width: 16,
        height: 16,
        borderRadius: "4px",
        ...levelFill(level),
      }}
    />
  );
}

/** A color, with the pattern the map uses where a color alone isn't enough. */
export function levelFill({ id, color }: Level) {
  if (id === "no_travel") {
    return {
      background: `repeating-linear-gradient(135deg, ${color} 0 4px, #fff 4px 7px)`,
      boxShadow: `inset 0 0 0 1.5px ${color}`,
    };
  }
  if (id === "unknown") return { background: "#fff", border: `2px dashed ${color}` };
  return { background: color };
}
