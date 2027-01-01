import { Box, type Theme, useMediaQuery } from "@mui/material";
import { type Ref, useCallback, useRef } from "react";
import type { HeatmapLayer } from "../../api/trips";
import { Panel } from "../../components/Panel";
import { Sign, SignButton } from "../../components/Sign";
import { COLORS, TAPE } from "../../theme";
import { useEscape } from "../../useEscape";
import { TimeBar } from "../heatmap/TimeBar";
import { WeatherPanel } from "../heatmap/WeatherPanel";
import { Answer } from "../routes/Answer";
import { CheckpointList } from "../routes/CheckpointList";
import { ComparePanel } from "../routes/ComparePanel";
import { recommended } from "../routes/reasons";
import { WhyPanel } from "../routes/WhyPanel";
import type { PlannedTrip } from "../trip/TripForm";

export type PanelName = "why" | "compare" | "weather" | "checkpoints";

interface Props {
  trip: PlannedTrip;
  heading: Ref<HTMLHeadingElement>;
  hidden: boolean;
  onEdit: () => void;
  selectedId: number | null;
  /** Selecting the selected route again shows all of them. */
  onSelect: (id: number) => void;
  panel: PanelName | null;
  onPanelChange: (panel: PanelName | null) => void;
  /** An index into the shown route's Checkpoints. */
  openCheckpoint: number | null;
  onToggleCheckpoint: (index: number) => void;
  layer: HeatmapLayer;
  onLayerChange: (layer: HeatmapLayer) => void;
  onHourChange: (hour: number) => void;
}

/**
 * Over the map: a sign with the answer, and buttons for everything else. What covers a
 * side of the map says so in `data-covers`, and the map keeps the routes clear of it.
 */
export function Results({
  trip,
  heading,
  hidden,
  onEdit,
  selectedId,
  onSelect,
  panel,
  onPanelChange,
  openCheckpoint,
  onToggleCheckpoint,
  layer,
  onLayerChange,
  onHourChange,
}: Props) {
  const { plan } = trip;
  const wide = useMediaQuery<Theme>((theme) => theme.breakpoints.up("md"));
  const openers = useRef(new Map<PanelName, HTMLButtonElement>());
  const selected = plan.options.find(({ id }) => id === selectedId) ?? null;
  const best = recommended(plan);
  const route = selected ?? best;
  const count = plan.options.length;

  const close = useCallback(() => {
    if (panel) openers.current.get(panel)?.focus();
    onPanelChange(null);
  }, [panel, onPanelChange]);
  useEscape(panel && !hidden ? close : null);

  function opener(name: PanelName, text: string, solid = false) {
    return (
      <SignButton
        ref={(button) => {
          if (button) openers.current.set(name, button);
          else openers.current.delete(name);
        }}
        aria-expanded={panel === name}
        onClick={() => (panel === name ? close() : onPanelChange(name))}
        sx={{
          flex: { xs: "1 1 auto", md: "none" },
          px: { xs: 0.5, md: 2.25 },
          minHeight: { md: 50 },
          minWidth: 0,
          fontSize: { xs: "0.9375rem", md: "1.0625rem" },
          ...(solid &&
            panel === null && {
              bgcolor: "#fff",
              color: "var(--sign)",
              "&:hover": { bgcolor: COLORS.mint },
            }),
        }}
      >
        {text}
      </SignButton>
    );
  }

  const notBest = route !== best;
  const why = opener(
    "why",
    wide
      ? notBest
        ? `Why not Route ${route.id}`
        : "Why this route"
      : notBest
        ? "Why not"
        : "Why",
    wide,
  );
  const compare =
    count > 1 &&
    opener(
      "compare",
      !wide ? "Compare" : count === 2 ? "Compare both" : `Compare all ${count}`,
    );
  const weather = opener("weather", "Weather");
  const checkpoints = opener("checkpoints", "Checkpoints");

  const opened = {
    why: <WhyPanel key="why" trip={trip} route={route} onClose={close} />,
    compare: (
      <ComparePanel
        key="compare"
        plan={plan}
        selectedId={selectedId}
        onSelect={onSelect}
        onClose={close}
      />
    ),
    weather: (
      <WeatherPanel
        key="weather"
        heatmap={plan.heatmap}
        layer={layer}
        onLayerChange={onLayerChange}
        onClose={close}
      />
    ),
    checkpoints: (
      <Panel
        key="checkpoints"
        title={`Checkpoints on Route ${route.id}`}
        onClose={close}
      >
        <CheckpointList
          option={route}
          open={openCheckpoint}
          onToggle={onToggleCheckpoint}
        />
      </Panel>
    ),
  };
  const inSign = panel === "why" || panel === "compare";

  return (
    <Box
      component="section"
      aria-label="Results"
      sx={{
        position: "absolute",
        inset: 0,
        zIndex: 1,
        display: hidden ? "none" : "flex",
        flexDirection: "column",
        // The map between the parts can be dragged.
        pointerEvents: "none",
        "& > *, & > * > *": { pointerEvents: "auto" },
      }}
    >
      <Box
        sx={{
          flex: 1,
          minHeight: 0,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          p: { xs: 1, md: 2.5 },
          pointerEvents: "none !important",
        }}
      >
        <Sign
          component="section"
          aria-label="Recommendation"
          danger={!plan.recommendation.safe_to_depart}
          data-covers={wide ? "left" : "top"}
          sx={{
            "--quiet": plan.recommendation.safe_to_depart ? COLORS.mint : "#fbdcdd",
            width: { xs: "100%", md: 450 },
            maxHeight: "100%",
          }}
        >
          <Box
            sx={{
              flexShrink: 0,
              px: { xs: 1.5, md: 2.5 },
              py: { xs: 1, md: 2.25 },
            }}
          >
            <Answer
              trip={trip}
              selected={selected}
              short={wide ? inSign : panel !== null}
              heading={heading}
              onShowAll={() => selected && onSelect(selected.id)}
              onEdit={onEdit}
            />
            {wide && (
              <Box sx={{ display: "flex", gap: 1.25, mt: 2 }}>
                {why}
                {compare}
              </Box>
            )}
          </Box>
          {wide && inSign && opened[panel]}
        </Sign>
        {wide && (
          <Box
            sx={{
              display: "flex",
              flexDirection: "column",
              alignItems: "flex-end",
              gap: 1.5,
              maxHeight: "100%",
              // Above the map's credits.
              pb: 3,
              pointerEvents: "none !important",
              "& > *": { pointerEvents: "auto" },
            }}
          >
            <Box
              data-covers=""
              sx={{
                "--sign": (theme) => theme.palette.primary.main,
                display: "flex",
                gap: 2,
                p: "3px",
                // Signs of their own, with a green edge around the white one.
                "& button:not([aria-expanded=true])": { bgcolor: "var(--sign)" },
                "& button, & button:hover": {
                  boxShadow: "0 0 0 3px var(--sign), 0 8px 24px rgb(11 42 28 / 25%)",
                },
              }}
            >
              {weather}
              {checkpoints}
            </Box>
            {panel && !inSign && (
              <Sign data-covers="right" sx={{ width: 350, minHeight: 0 }}>
                {opened[panel]}
              </Sign>
            )}
          </Box>
        )}
      </Box>
      <Box
        data-covers="bottom"
        sx={{
          "--focus": "#fff",
          "--sign": COLORS.bar,
          position: "relative",
          bgcolor: COLORS.bar,
          color: "#fff",
        }}
      >
        {!wide && panel && (
          <Box
            data-covers="bottom"
            sx={{
              position: "absolute",
              inset: "auto 0 100%",
              display: "flex",
              flexDirection: "column",
              maxHeight: "min(42svh, 400px)",
              border: "4px solid",
              borderColor: "primary.main",
              borderBottom: 0,
              borderRadius: "16px 16px 0 0",
              overflow: "hidden",
              boxShadow: "0 -6px 24px rgb(11 42 28 / 28%)",
            }}
          >
            {opened[panel]}
          </Box>
        )}
        <Box aria-hidden sx={{ height: { xs: 8, md: 12 }, background: TAPE }} />
        {!wide && (
          <Box sx={{ display: "flex", gap: 0.75, px: 1, pt: 1 }}>
            {why}
            {compare}
            {weather}
            {checkpoints}
          </Box>
        )}
        <TimeBar plan={plan} onHourChange={onHourChange} />
      </Box>
    </Box>
  );
}
