import { Box, Typography } from "@mui/material";
import { useEffect, useState } from "react";
import { request } from "../../api/client";

interface Health {
  status: "ok";
  database: "up" | "down";
}

export function StatusLine() {
  const [service, setService] = useState("Checking service…");
  const [database, setDatabase] = useState<Health["database"] | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    request<Health>("/health", { signal: controller.signal })
      .then(({ database }) => {
        setService("Service online");
        setDatabase(database);
      })
      .catch(() => {
        if (!controller.signal.aborted) setService("Service unavailable");
      });
    return () => controller.abort();
  }, []);

  return (
    <Typography role="status" variant="body2" color="textSecondary" noWrap>
      {service}
      {database && (
        <Box component="span" sx={{ display: { xs: "none", sm: "inline" } }}>
          {" · Database "}
          {database}
        </Box>
      )}
    </Typography>
  );
}
