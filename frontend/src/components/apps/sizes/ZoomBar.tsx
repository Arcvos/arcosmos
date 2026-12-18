// What goes with the size comparison's drawing (SizeCanvas.tsx) wherever it's shown: its zoom,
// and what a star of no published type is drawn as. In the comparison's inspector, and in the
// Gaia viewer's dialog beside the Sun (gaia/BesideSun.tsx).
import { MinusIcon, PlusIcon, RotateCcwIcon } from "lucide-react";
import { Hint } from "#/components/apps/parts";
import { EstimateBadge } from "#/components/apps/portrait/EstimateBadge";
import { Button } from "#/components/ui/button";
import type { Drawn } from "./outcome";

/** How much one press of a zoom button scales the view. */
const BUTTON_STEP = 2;

/** The zoom, from both in view to the smaller up close, and what's to scale. */
export function ZoomBar({
  zoom,
  onZoom,
  onStep,
  zoomable,
  magnification: times,
  smallerName,
}: {
  zoom: number;
  onZoom: (t: number) => void;
  /** Scales the view by a factor, above 1 closer. */
  onStep: (factor: number) => void;
  zoomable: boolean;
  magnification: number;
  smallerName: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Zoom out"
          title="Zoom out (−)"
          disabled={!zoomable || zoom <= 0}
          onClick={() => onStep(1 / BUTTON_STEP)}
        >
          <MinusIcon />
        </Button>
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
          className="h-1.5 min-w-0 flex-1 cursor-pointer accent-nebula disabled:cursor-default disabled:opacity-40"
        />
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Zoom in"
          title="Zoom in (+)"
          disabled={!zoomable || zoom >= 1}
          onClick={() => onStep(BUTTON_STEP)}
        >
          <PlusIcon />
        </Button>
        <span className="w-12 text-right font-mono text-xs text-foreground/85 tabular-nums">
          ×{formatTimes(times)}
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Show both"
          title="Show both (0)"
          disabled={zoom <= 0}
          onClick={() => onZoom(0)}
        >
          <RotateCcwIcon />
        </Button>
      </div>
      <div className="flex justify-between gap-3 px-1 text-[11px] text-muted-foreground">
        <span>Both in view</span>
        <span className="truncate">{smallerName} up close</span>
      </div>
      <p className="flex items-center gap-1 px-1 text-[11px] text-muted-foreground">
        {zoomable ? "Sizes to scale" : "Sizes to scale; both fit, so there's nothing to zoom"}
        <Hint label="What the drawing shows">
          Each is drawn at its radius, so their sizes compare truly, at any zoom. A star's colors
          follow its spectral type or temperature, as in the object lookup, or where no type is
          published, the type Arcosmos estimates from its color and brightness; its surface pattern,
          rim and glow are illustrative, not to scale. No one has seen what a planet beyond the
          Solar System looks like: each is drawn as rock, a Neptune-like world or a gas giant by its
          radius alone, in made-up colors. The Sun's planets are drawn as wide as their equator and
          as tall as their poles. Mercury, Earth, Mars and Jupiter wear NASA's global maps of them;
          Venus and Uranus are nearly featureless in visible light; Saturn and Neptune have no NASA
          global map, so their bands and clouds are stand-ins, in their own colors.
        </Hint>
      </p>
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
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1 text-xs text-muted-foreground">
      <span>
        {object.canonical_name}:{" "}
        <span className="text-foreground/90">{estimate.title.replace("Likely", "likely")}</span>
      </span>
      <EstimateBadge estimate={estimate} />
    </p>
  );
}
