import { Box, IconButton, Typography } from "@mui/material";
import { type ReactNode, useEffect, useId, useRef } from "react";

interface Props {
  title: string;
  onClose: () => void;
  children: ReactNode;
}

/** What a button opens. Takes the focus, so the keyboard continues inside it. */
export function Panel({ title, onClose, children }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useEffect(() => panel.current?.focus({ preventScroll: true }), []);

  return (
    <Box
      ref={panel}
      component="section"
      aria-labelledby={titleId}
      tabIndex={-1}
      sx={{
        "--focus": (theme) => theme.palette.text.primary,
        position: "relative",
        minHeight: 0,
        overflowY: "auto",
        px: { xs: 2, md: 2.5 },
        py: 2,
        bgcolor: "background.paper",
        color: "text.primary",
        outlineOffset: "-3px !important",
      }}
    >
      <Typography id={titleId} variant="h2" sx={{ mb: 1, pr: 5 }}>
        {title}
      </Typography>
      <IconButton
        aria-label="Close"
        onClick={onClose}
        sx={{ position: "absolute", top: 6, right: 8, color: "inherit" }}
      >
        <svg viewBox="0 0 20 20" width="20" aria-hidden="true">
          <path
            d="M5 5l10 10M15 5L5 15"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        </svg>
      </IconButton>
      {children}
    </Box>
  );
}
