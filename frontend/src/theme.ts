import { alpha, createTheme } from "@mui/material";

/** Road-sign colors that aren't part of the palette. */
export const COLORS = {
  ink: "#17211c",
  /** Small text on green. */
  mint: "#d5ebe0",
  bar: "#111312",
  yellow: "#ffc62e",
  tape: "#d4202c",
  line: "#d3ddd8",
};

/** Red and white, like the tape on a trailer. */
export const TAPE = `repeating-linear-gradient(90deg, ${COLORS.tape} 0 72px, #fff 72px 144px)`;

// Dark areas set `--focus` to white.
const FOCUS = "3px solid var(--focus)";

export const theme = createTheme({
  palette: {
    mode: "light",
    primary: { main: "#00663f" },
    error: { main: "#b3121f" },
    background: { default: "#dcdcdc" },
    text: { primary: COLORS.ink, secondary: "#4a5750" },
    divider: COLORS.line,
  },
  shape: { borderRadius: 8 },
  typography: {
    fontFamily: "Overpass, system-ui, sans-serif",
    fontWeightRegular: 500,
    h1: { fontWeight: 800, lineHeight: 1.05, letterSpacing: "-0.01em" },
    h2: { fontSize: "1.375rem", fontWeight: 800, lineHeight: 1.2 },
    h3: { fontSize: "1rem", fontWeight: 700, lineHeight: 1.4 },
    body2: { fontSize: "0.9375rem" },
    caption: { fontSize: "0.875rem", lineHeight: 1.35 },
    button: { textTransform: "none", fontWeight: 700 },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        "@font-face": {
          fontFamily: "Overpass",
          src: 'url("/fonts/overpass-latin.woff2") format("woff2")',
          fontWeight: "100 900",
          fontDisplay: "swap",
        },
        ":root": { "--focus": COLORS.ink },
        body: { fontVariantNumeric: "tabular-nums" },
        ":focus-visible": { outline: FOCUS, outlineOffset: 2 },
      },
    },
    MuiButtonBase: {
      styleOverrides: {
        // MUI marks focus with a faint tint only.
        root: { "&.Mui-focusVisible": { outline: FOCUS, outlineOffset: 2 } },
      },
    },
    // Their containers would cut off an outline outside them.
    MuiListItemButton: {
      styleOverrides: { root: { "&.Mui-focusVisible": { outlineOffset: -3 } } },
    },
    MuiToggleButton: {
      styleOverrides: {
        root: {
          minHeight: 44,
          minWidth: 48,
          "&.Mui-focusVisible": { outlineOffset: -3 },
        },
      },
    },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: { root: { minHeight: 44 } },
    },
    MuiIconButton: { styleOverrides: { root: { width: 44, height: 44 } } },
    MuiSlider: {
      styleOverrides: {
        thumb: { "&.Mui-focusVisible": { outline: FOCUS, outlineOffset: 2 } },
      },
    },
    // Children keep their own margins and order.
    MuiStack: { defaultProps: { useFlexGap: true } },
    MuiAlert: {
      styleOverrides: {
        standard: ({ ownerState, theme }) => {
          const { main } = theme.palette[ownerState.severity ?? "success"];
          return {
            backgroundColor: alpha(main, 0.08),
            border: `1px solid ${alpha(main, 0.5)}`,
            color: theme.palette.text.primary,
          };
        },
      },
    },
  },
});
