import { Typography } from "@mui/material";
import { useEffect, useState } from "react";
import { request } from "../../api/client";

interface Health {
  status: "ok";
  database: "up" | "down";
}

export function StatusLine() {
  const [text, setText] = useState("Checking service…");

  useEffect(() => {
    const controller = new AbortController();
    request<Health>("/health", { signal: controller.signal })
      .then(({ database }) => setText(`Service online · Database ${database}`))
      .catch(() => {
        if (!controller.signal.aborted) setText("Service unavailable");
      });
    return () => controller.abort();
  }, []);

  return (
    <Typography role="status" variant="body2" color="text.secondary">
      {text}
    </Typography>
  );
}
