import { useEffect, useRef, useState } from "react";
import { cn } from "cn";
import { Hint } from "#/components/apps/parts";
import type { Portrait } from "./portrait";
import { displayColor } from "./spectral";

/** How each kind of portrait is drawn, and what in it is made up. */
const ABOUT: Record<Portrait["kind"], string> = {
  stars:
    "The color is a blackbody's at the star's temperature, deepened a little for the screen. The temperature is the published effective temperature when there is one, else a typical one for its spectral type. The size follows its luminosity class (dwarf, giant, supergiant), not its radius. Flares and starspots mark SIMBAD types for eruptive and spotted stars. The surface pattern is made up.",
  neutron_star:
    "Drawn from its SIMBAD type. A pulsar's beams sweep past as they do in the sky, slowed down; the angles and field lines are illustrative.",
  black_hole:
    "Drawn from its SIMBAD type, with the landing page's black hole. The disk and the lensed sky are illustrative, not this object's.",
};

/** A stable number in [0, 1) from an object id, so each object's portrait looks the same every time. */
function seedOf(id: string) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

/** The glow shown before the canvas draws, and kept when the device can't run WebGL. */
function fallback(portrait: Portrait): React.CSSProperties {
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
  const core = portrait.kind === "stars" ? "18%" : "3%";
  return {
    backgroundImage: `radial-gradient(circle at 50% 50%, rgb(${r} ${g} ${b}) 0 ${core}, rgb(${r} ${g} ${b} / 0.25) calc(${core} + 4%), transparent 45%)`,
  };
}

/**
 * An animated illustration of an object, drawn from its published spectral type and
 * SIMBAD types, with a caption that says what it was drawn from. Key it by object id: a
 * new object needs a new canvas.
 */
export function ObjectPortrait({ portrait, objectId }: { portrait: Portrait; objectId: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [live, setLive] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let stop: (() => void) | null = null;
    let cancelled = false;
    void import("./renderer").then(async ({ startPortrait }) => {
      if (cancelled) return;
      stop = await startPortrait(canvas, portrait, seedOf(objectId));
      if (cancelled) stop?.();
      else if (stop) setLive(true);
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [portrait, objectId]);

  return (
    <figure className="flex flex-col gap-2.5">
      <div
        className="relative h-[clamp(190px,26vw,300px)] overflow-hidden rounded-xl border border-border/70 bg-[#030309]"
        style={fallback(portrait)}
      >
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className={cn(
            "absolute inset-0 block h-full w-full transition-opacity duration-700",
            live ? "opacity-100" : "opacity-0",
          )}
        />
      </div>
      <figcaption className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span className="text-sm text-foreground/90">{portrait.title}</span>
        <span className="flex items-center gap-1">
          Illustration, not to scale
          <Hint label="How this illustration is drawn">{ABOUT[portrait.kind]}</Hint>
        </span>
        {portrait.basis.length > 0 && (
          <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span>Drawn from</span>
            {portrait.basis.map((b, i) => (
              <span key={b.label + b.value} className="whitespace-nowrap">
                {b.label} <span className="font-mono text-foreground/85">{b.value}</span> (
                {b.catalog}){i < portrait.basis.length - 1 && ","}
              </span>
            ))}
          </span>
        )}
        {portrait.basis.length === 0 && (
          <span>No spectral type or temperature is published, so it's drawn white.</span>
        )}
      </figcaption>
    </figure>
  );
}
