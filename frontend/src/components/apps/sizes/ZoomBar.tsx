// What goes with the size comparison's drawing (SizeCanvas.tsx) wherever it's shown: its zoom,
// and what a star of no published type is drawn as. In the comparison's card, and in the Gaia
// viewer's dialog beside the Sun (gaia/BesideSun.tsx).
import { MinusIcon, PlusIcon } from "lucide-react";
import { Hint } from "#/components/apps/parts";
import { EstimateBadge } from "#/components/apps/portrait/EstimateBadge";
import { GroupLabel } from "#/components/ui/facts";
import { ICON_BUTTON } from "#/components/ui/looks";
import { ButtonWord, ViewportButton, ViewportControls } from "#/components/apps/viewport/Viewport";
import type { Drawn } from "./outcome";

/** How much one press of a zoom button scales the view. */
const BUTTON_STEP = 2;

interface Zoom {
  zoom: number;
  onZoom: (t: number) => void;
  /** Scales the view by a factor, above 1 closer. */
  onStep: (factor: number) => void;
  zoomable: boolean;
}

/** The zoom's buttons, in the frame's dock. */
export function ZoomButtons({ zoom, onZoom, onStep, zoomable }: Zoom) {
  return (
    <ViewportControls>
      <ViewportButton
        data-control="zoom"
        aria-label="Zoom out"
        title="Zoom out (−)"
        disabled={!zoomable || zoom <= 0}
        onClick={() => onStep(1 / BUTTON_STEP)}
      >
        <MinusIcon />
      </ViewportButton>
      <ViewportButton
        data-control="zoom"
        aria-label="Zoom in"
        title="Zoom in (+)"
        disabled={!zoomable || zoom >= 1}
        onClick={() => onStep(BUTTON_STEP)}
      >
        <PlusIcon />
      </ViewportButton>
      <ViewportButton
        aria-label="Show both"
        title="Show both (0)"
        disabled={zoom <= 0}
        onClick={() => onZoom(0)}
      >
        <BothIcon />
        <ButtonWord>Show both</ButtonWord>
      </ViewportButton>
    </ViewportControls>
  );
}

/** Two disks side by side, drawn as lucide's icons are. */
function BothIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <circle cx="6" cy="15" r="3" />
      <circle cx="16" cy="12" r="6" />
    </svg>
  );
}

/**
 * The zoom, from both in view to the smaller up close, and what's to scale. With its own
 * buttons, `buttons`, where the drawing has no dock (ZoomButtons).
 */
export function ZoomBar({
  zoom,
  onZoom,
  onStep,
  zoomable,
  magnification: times,
  smallerName,
  buttons = false,
}: Zoom & {
  magnification: number;
  smallerName: string;
  buttons?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-3">
        <GroupLabel>
          Sizes to scale
          <Hint label="What the drawing shows">
            Each is drawn at its radius, so their sizes compare truly, at any zoom. A star's colors
            follow its spectral type or temperature, as in the object lookup, or where no type is
            published, the type Arcosmos estimates from its color and brightness; its surface
            pattern, rim and glow are illustrative, not to scale. No one has seen what a planet
            beyond the Solar System looks like: each is drawn as rock, a Neptune-like world or a gas
            giant by its radius alone, in made-up colors. The Sun's planets are drawn as wide as
            their equator and as tall as their poles. Mercury, Earth, Mars and Jupiter wear NASA's
            global maps of them; Venus and Uranus are nearly featureless in visible light; Saturn
            and Neptune have no NASA global map, so their bands and clouds are stand-ins, in their
            own colors.
          </Hint>
        </GroupLabel>
        <span className="text-xs font-semibold tabular-nums">×{formatTimes(times)}</span>
      </div>
      <div className="flex items-center gap-2">
        {buttons && (
          <button
            type="button"
            aria-label="Zoom out"
            title="Zoom out (−)"
            disabled={!zoomable || zoom <= 0}
            onClick={() => onStep(1 / BUTTON_STEP)}
            className={ICON_BUTTON}
          >
            <MinusIcon />
          </button>
        )}
        <input
          type="range"
          min={0}
          max={1000}
          step={1}
          value={Math.round(zoom * 1000)}
          onChange={(event) => onZoom(Number(event.target.value) / 1000)}
          disabled={!zoomable}
          aria-label={`Zoom, from both to ${smallerName} up close`}
          aria-valuetext={`${formatTimes(times)} times`}
          style={{ "--at": zoom } as React.CSSProperties}
          className="slider h-6 min-w-0 flex-1 cursor-pointer rounded-md text-nebula disabled:cursor-default disabled:opacity-40"
        />
        {buttons && (
          <button
            type="button"
            aria-label="Zoom in"
            title="Zoom in (+)"
            disabled={!zoomable || zoom >= 1}
            onClick={() => onStep(BUTTON_STEP)}
            className={ICON_BUTTON}
          >
            <PlusIcon />
          </button>
        )}
      </div>
      <div className="flex justify-between gap-3 text-xs text-muted-foreground">
        {zoomable ? (
          <>
            <span className="shrink-0">Both in view</span>
            <span className="truncate">{smallerName} up close</span>
          </>
        ) : (
          <span>Both fit, so there's nothing to zoom</span>
        )}
      </div>
    </div>
  );
}

/** A magnification as the zoom bar shows it: 1.6, 24, 3200. */
function formatTimes(times: number) {
  if (times < 10) return times.toFixed(1);
  return String(Number(times.toPrecision(2)));
}

/**
 * What a star with no published type is drawn as, under the drawing's controls, marked as the
 * estimate it is. Nothing for any other body.
 */
export function EstimatedType({ star }: { star: Drawn }) {
  const { object, estimate } = star;
  if (!estimate) return null;
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
      <span>
        {object.canonical_name}:{" "}
        <span className="text-foreground/85">{estimate.title.replace("Likely", "likely")}</span>
      </span>
      <EstimateBadge estimate={estimate} />
    </p>
  );
}
