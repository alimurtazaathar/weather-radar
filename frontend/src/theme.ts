import { alpha, createTheme } from "@mui/material";

const FOCUS = "2px solid #fff";

export const theme = createTheme({
  palette: {
    mode: "dark",
    primary: { main: "#2dd4bf" },
    background: { default: "#0a1628", paper: "#10203a" },
    divider: "rgba(148, 184, 220, 0.2)",
  },
  shape: { borderRadius: 8 },
  typography: {
    fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    h6: { fontWeight: 600 },
    subtitle1: { fontWeight: 600, lineHeight: 1.5 },
    button: { textTransform: "none", fontWeight: 600 },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: { ":focus-visible": { outline: FOCUS, outlineOffset: 2 } },
    },
    MuiButtonBase: {
      styleOverrides: {
        // MUI marks focus with a faint tint only.
        root: { "&.Mui-focusVisible": { outline: FOCUS, outlineOffset: 2 } },
      },
    },
    // Their containers would cut off an outline outside them.
    MuiCardActionArea: {
      styleOverrides: { root: { "&.Mui-focusVisible": { outlineOffset: -3 } } },
    },
    MuiListItemButton: {
      styleOverrides: { root: { "&.Mui-focusVisible": { outlineOffset: -3 } } },
    },
    MuiToggleButton: {
      styleOverrides: {
        root: {
          "&.Mui-focusVisible": { outlineOffset: -3 },
          "@media (pointer: coarse)": { minHeight: 44, minWidth: 48 },
        },
      },
    },
    MuiButton: {
      styleOverrides: { root: { "@media (pointer: coarse)": { minHeight: 44 } } },
    },
    MuiSlider: {
      styleOverrides: {
        thumb: { "&.Mui-focusVisible": { outline: FOCUS, outlineOffset: 2 } },
      },
    },
    // Children keep their own margins and order.
    MuiStack: { defaultProps: { useFlexGap: true } },
    // One surface color, whatever the elevation.
    MuiPaper: { styleOverrides: { root: { backgroundImage: "none" } } },
    MuiAlert: {
      styleOverrides: {
        standard: ({ ownerState, theme }) => {
          const { main } = theme.palette[ownerState.severity ?? "success"];
          return {
            backgroundColor: alpha(main, 0.12),
            border: `1px solid ${alpha(main, 0.5)}`,
            color: theme.palette.text.primary,
          };
        },
      },
    },
  },
});
