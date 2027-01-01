import { Box } from "@mui/material";

/** A route's number on a shield, as on the map. */
export function RouteNumber({ id }: { id: number }) {
  return (
    <Box
      component="span"
      sx={{
        flexShrink: 0,
        display: "inline-grid",
        placeItems: "center",
        width: 34,
        height: 34,
        pt: "2px",
        borderRadius: "6px 6px 13px 13px",
        bgcolor: "text.primary",
        color: "#fff",
        fontSize: "1.25rem",
        fontWeight: 800,
        lineHeight: 1,
      }}
    >
      {id}
    </Box>
  );
}
