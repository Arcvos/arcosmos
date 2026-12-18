import { useEffect, useRef, useState } from "react";
import { cn } from "cn";
import { Hint } from "#/components/apps/parts";
import type { Insets } from "#/components/apps/viewport/insets";
import { FINE_PRINT, GroupLabel } from "#/components/apps/viewport/overlay";
import { useViewport } from "#/components/apps/viewport/Viewport";
import { freeRemoved } from "#/lib/canvas";
import type { Portrait } from "./portrait";
import { PerfReadout } from "./PerfReadout";
import type { ObjectPortraitRun } from "./renderer";
import { displayColor } from "./spectral";

/** How each kind of portrait is drawn, and what in it is made up. */
const ABOUT: Record<Portrait["kind"], string> = {
  stars:
    "The color is a model spectrum's (PHOENIX) at the star's temperature, for a dwarf, a giant or a supergiant as its size says, since a cool star's molecular bands deepen as its gravity falls; it's deepened a little for the screen. Below about 3,600 K the models turn back toward yellow, where real giants don't, so the coolest giants and supergiants deepen as real M giants' spectra from Gaia do. Carbon stars, S stars and M stars from M7 on are redder than any model here, since molecules in their atmospheres absorb much of their blue and green light: a carbon star takes the color real carbon stars' spectra have at its Gaia BP − RP, an S or late M star the color of its own B−V and V−I from Hipparcos, and either, without those, the typical colors of its class. The darker lanes between convection cells take the color of cooler gas, or for a hot star a deeper shade of its own. The temperature is the published effective temperature when there is one; else, for a single star within 70 pc, where dust reddens nothing to speak of, the one at which its model has its measured B−V from Hipparcos; else a typical one for its spectral type; else, with none of those, Gaia DR4's model temperature (ESA's preferred value). The size follows its luminosity class (dwarf, giant, supergiant), not its radius. Without one, a SIMBAD type sets it, even a type SIMBAD only suspects, when it is the main one: Stephenson 2-18 is drawn as a supergiant candidate. Where nothing published says more than that it's a star, its type and size are Arcosmos's own estimate, from its color and brightness, and the title says so. Flares and starspots mark SIMBAD types for eruptive and spotted stars. The surface pattern, the bright rim and the flames at the edge are made up.",
  neutron_star:
    "Drawn from its SIMBAD type. A pulsar's beams sweep past as they do in the sky, slowed down; the angles and field lines are illustrative.",
  black_hole:
    "Drawn from its SIMBAD type, with the landing page's black hole. The disk and the lensed sky are illustrative, not this object's.",
};

/** A stable number in [0, 1) from an object id, so each object's portrait looks the same every time. */
export function seedOf(id: string) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

/**
 * The glow shown before the canvas draws, and kept when the device can't run WebGL,
 * centered where the picture will be: in the space the panels leave.
 */
function fallback(portrait: Portrait, insets: Insets): React.CSSProperties {
  if (portrait.kind === "black_hole") {
    return {
      backgroundImage: "url(/black-hole-still.webp)",
      backgroundSize: "cover",
      backgroundPosition: "center",
    };
  }
  const [r, g, b] =
    portrait.kind === "stars"
      ? displayColor(portrait.stars[0].color).map((c) => Math.round(255 * c ** (1 / 2.2)))
      : [184, 214, 255];
  // The star's radius is a share of the frame's height (renderer.ts), so the glow is too.
  const core = portrait.kind === "stars" ? "18vmin" : "2vmin";
  const { top, right, bottom, left } = insets;
  const at = `calc(${left}px + (100% - ${left + right}px) / 2) calc(${top}px + (100% - ${top + bottom}px) / 2)`;
  return {
    backgroundImage: `radial-gradient(circle at ${at}, rgb(${r} ${g} ${b}) 0 ${core}, rgb(${r} ${g} ${b} / 0.25) calc(${core} + 4vmin), transparent 45vmin)`,
  };
}

/**
 * An animated illustration of an object, drawn from its published spectral type and
 * SIMBAD types. It fills its Viewport, centered in the space the panels leave.
 * PortraitCaption says what it was drawn from. Key it by object id: a new object needs a
 * new canvas.
 *
 * Dragging anywhere on it turns the star (turning.ts), but for a black hole. `overPage`
 * says it lies on a page a finger scrolls, so there only a sideways swipe turns the star.
 * `small` draws it in a card: without the glow under it, sized for a whole frame, which
 * shows until the canvas draws, and without the perf readout.
 */
export function PortraitCanvas({
  portrait,
  objectId,
  overPage = true,
  small = false,
  onDrawn,
}: {
  portrait: Portrait;
  objectId: string;
  overPage?: boolean;
  small?: boolean;
  /** Told once its first frame is drawn, or that the device can't draw it. */
  onDrawn?: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const run = useRef<ObjectPortraitRun | null>(null);
  // Null until it's known whether the device can draw it.
  const [live, setLive] = useState<boolean | null>(null);
  const [turns, setTurns] = useState(false);
  const { insets, fullscreen } = useViewport();
  const insetsRef = useRef(insets);
  insetsRef.current = insets;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    void import("./renderer").then(async ({ startPortrait }) => {
      if (cancelled) return;
      const started = await startPortrait(canvas, portrait, seedOf(objectId), insetsRef.current);
      if (cancelled) {
        started?.stop();
        freeRemoved(canvas);
        return;
      }
      run.current = started;
      setLive(started !== null);
      setTurns(Boolean(started?.grip));
    });
    return () => {
      cancelled = true;
      if (!run.current) return;
      run.current.stop();
      run.current = null;
      freeRemoved(canvas);
    };
  }, [portrait, objectId]);

  // Told from here, not as it starts, so the canvas is on the page by then.
  useEffect(() => {
    if (live !== null) onDrawn?.();
  }, [live, onDrawn]);

  // The panels moved: center the picture in the space they now leave.
  useEffect(() => run.current?.setInsets(insets), [insets]);

  // One pointer turns the star; a second finger is left to the browser.
  const dragged = useRef<{ pointer: number; x: number; y: number } | null>(null);
  function onPointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    const grip = run.current?.grip;
    const other = dragged.current && dragged.current.pointer !== event.pointerId;
    if (!grip || other || event.button !== 0) return;
    const canvas = event.currentTarget;
    canvas.setPointerCapture(event.pointerId);
    const box = canvas.getBoundingClientRect();
    grip.grab(event.clientX - box.left, event.clientY - box.top);
    dragged.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY };
  }
  function onPointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    const last = dragged.current;
    if (last?.pointer !== event.pointerId) return;
    run.current?.grip?.drag(event.clientX - last.x, event.clientY - last.y, event.timeStamp);
    dragged.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY };
  }
  /** Lifted, a flicked star glides on; taken by the browser (a scroll, another window), not. */
  function onPointerEnd(event: React.PointerEvent<HTMLCanvasElement>) {
    if (dragged.current?.pointer !== event.pointerId) return;
    dragged.current = null;
    run.current?.grip?.release(event.type === "pointerup" ? event.timeStamp : null);
  }

  return (
    <div className="absolute inset-0" style={small ? undefined : fallback(portrait, insets)}>
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={`${portrait.title}: an illustration, not to scale`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onLostPointerCapture={onPointerEnd}
        className={cn(
          "absolute inset-0 block h-full w-full transition-opacity duration-700 select-none",
          live ? "opacity-100" : "opacity-0",
          turns && "cursor-grab active:cursor-grabbing",
          turns && (overPage && !fullscreen ? "touch-pan-y touch-pinch-zoom" : "touch-none"),
        )}
      />
      {!small && <PerfReadout insets={insets} />}
    </div>
  );
}

/** What a portrait shows and what it was drawn from, for under or over it. */
export function PortraitCaption({
  portrait,
  badge,
}: {
  portrait: Portrait;
  /** After the title: that it's an estimate. */
  badge?: React.ReactNode;
}) {
  return (
    <>
      <p className="text-sm font-semibold">
        {portrait.title}
        {badge && <> {badge}</>}
      </p>
      <PortraitBasis portrait={portrait} />
    </>
  );
}

/** That it's an illustration, and the values it was drawn from. */
export function PortraitBasis({ portrait }: { portrait: Portrait }) {
  return (
    <div className="flex flex-col gap-1">
      <GroupLabel>
        Illustration, not to scale
        <Hint label="How this illustration is drawn">{ABOUT[portrait.kind]}</Hint>
      </GroupLabel>
      {/* Not on a phone, where the card leaves the star in view. */}
      <p className={cn(FINE_PRINT, "max-sm:hidden")}>
        {portrait.basis.length > 0 ? (
          <>
            Drawn from{" "}
            {portrait.basis.map((b, i) => (
              <span key={b.label + b.value}>
                {b.label} <span className="whitespace-nowrap text-foreground/90">{b.value}</span> (
                {b.catalog}){i < portrait.basis.length - 1 ? ", " : "."}
              </span>
            ))}
          </>
        ) : (
          "No spectral type or temperature is published, so it's drawn white."
        )}
      </p>
    </div>
  );
}
