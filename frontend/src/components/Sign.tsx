import { Box, type BoxProps, Button, styled } from "@mui/material";

interface Props extends BoxProps {
  /** Red instead of green. */
  danger?: boolean;
}

/** A road sign. Its parts take its color from `--sign`. */
export function Sign({ danger = false, sx, children, ...props }: Props) {
  return (
    <Box
      {...props}
      sx={[
        (theme) => ({
          "--sign": theme.palette[danger ? "error" : "primary"].main,
          "--focus": "#fff",
          display: "flex",
          flexDirection: "column",
          p: "4px",
          borderRadius: "16px",
          bgcolor: "var(--sign)",
          color: "#fff",
          boxShadow: "0 8px 24px rgb(11 42 28 / 25%)",
        }),
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      <Box
        sx={{
          display: "flex",
          flexDirection: "column",
          minHeight: 0,
          border: "3px solid #fff",
          borderRadius: "12px",
          overflow: "hidden",
        }}
      >
        {children}
      </Box>
    </Box>
  );
}

/** White while what it opens is open. */
export const SignButton = styled(Button)({
  minHeight: 44,
  border: "2px solid #fff",
  backgroundColor: "transparent",
  color: "#fff",
  lineHeight: 1.2,
  whiteSpace: "nowrap",
  "&:hover": { backgroundColor: "rgb(255 255 255 / 16%)" },
  "&[aria-expanded=true]": { backgroundColor: "#fff", color: "var(--sign)" },
});
