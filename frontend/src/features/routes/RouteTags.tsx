import { Chip, Stack } from "@mui/material";
import type { RouteOption } from "../../api/trips";

/** What is unusual about a route. */
export function RouteTags({ option }: { option: RouteOption }) {
  const tags = [
    option.long_detour && "Long Detour",
    option.generated && "Generated",
  ].filter((tag) => tag !== false);
  if (tags.length === 0) return null;
  return (
    <Stack direction="row" spacing={0.5} sx={{ flexWrap: "wrap" }}>
      {tags.map((tag) => (
        <Chip key={tag} size="small" variant="outlined" label={tag} />
      ))}
    </Stack>
  );
}
