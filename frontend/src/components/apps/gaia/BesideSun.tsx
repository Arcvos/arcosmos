// A picked star beside the Sun at their true relative size, as the size comparison draws the
// two, in the dialog its close-up opens in (StageDialog.tsx). Drawn from what the pick has
// asked for already: the star, which is offered only where it has a radius (pick/starObject.ts),
// and the Sun's object with its classifications (CloseUp.tsx).
import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRightIcon } from "lucide-react";
import { cn } from "cn";
import { sizeOf, type Answer } from "#/components/apps/pick/starObject";
import { seedOf } from "#/components/apps/portrait/ObjectPortrait";
import { canZoom, magnification, zoomBy } from "#/components/apps/sizes/layout";
import {
  comparedBody,
  comparisonSentence,
  radiusLine,
  radiusSource,
  type Drawn,
} from "#/components/apps/sizes/outcome";
import { SizeCanvas, type ComparedBody } from "#/components/apps/sizes/SizeCanvas";
import { EstimatedType, ZoomBar } from "#/components/apps/sizes/ZoomBar";
import type { CloseUp } from "./CloseUp";
import { StageDialog } from "./StageDialog";
import { PLAIN_BUTTON } from "#/components/apps/viewport/surface";

/** The pair as it's drawn, the Sun on the left, or why the Sun didn't load. */
type Pair =
  | {
      kind: "pair";
      sun: Drawn;
      star: Drawn;
      bodies: [ComparedBody, ComparedBody];
      radii: [number, number];
      seed: number;
    }
  | { kind: "problem"; text?: string };

/** The dialog's close button and the space around it, CSS pixels, in its top right corner. */
const CLOSE_BUTTON = 56;

/** Null until the Sun has loaded. */
function pairOf(answer: Answer | null, star: Drawn): Pair | null {
  if (answer?.status === "error") return { kind: "problem", text: answer.message };
  if (answer?.status !== "found") return null;
  const sun = sizeOf(answer);
  if (sun.kind === "problem") return { kind: "problem", text: sun.text ?? sun.title };
  return {
    kind: "pair",
    sun,
    star,
    bodies: [comparedBody(sun), comparedBody(star)],
    radii: [sun.radius.value, star.radius.value],
    // As the comparison's own page seeds it, so the two draw the same surfaces.
    seed: seedOf(`${sun.object.id}|${star.object.id}`),
  };
}

/** The star beside the Sun in a dialog like its close-up's. `children` is the button for it. */
export function BesideSunDialog({
  star,
  closeUp: { sun, retry },
  children,
}: {
  star: Drawn;
  closeUp: CloseUp;
  children: React.ReactElement;
}) {
  // Memoized: new bodies would restart the drawing.
  const pair = useMemo(() => pairOf(sun, star), [sun, star]);
  const [zoom, setZoom] = useState(0);
  const [aspect, setAspect] = useState(1.6);
  const drawn = pair?.kind === "pair" ? pair : null;

  return (
    <StageDialog
      trigger={children}
      onOpen={() => {
        setZoom(0);
        retry();
      }}
      drawing={
        drawn &&
        ((onDrawn) => (
          <SizeCanvas
            key={drawn.star.object.id}
            stars={drawn.bodies}
            radii={drawn.radii}
            seed={drawn.seed}
            zoom={zoom}
            onZoom={setZoom}
            onAspect={setAspect}
            onDrawn={onDrawn}
            clearCorner={CLOSE_BUTTON}
          />
        ))
      }
      waiting={pair === null ? "Loading the Sun" : null}
      title={`Sun vs ${star.object.canonical_name}`}
    >
      {pair?.kind === "problem" && <p className="text-sm text-muted-foreground">{pair.text}</p>}
      {drawn && <PairCaption pair={drawn} zoom={zoom} onZoom={setZoom} aspect={aspect} />}
      <Link
        to="/apps/sizes"
        search={{ a: "Sun", b: star.object.id }}
        className={cn(PLAIN_BUTTON, "mt-1 gap-2")}
      >
        Full comparison
        <ArrowRightIcon className="size-4" />
      </Link>
    </StageDialog>
  );
}

/** How the two compare, where the star's radius comes from, and the zoom. */
function PairCaption({
  pair: { sun, star, radii },
  zoom,
  onZoom,
  aspect,
}: {
  pair: Extract<Pair, { kind: "pair" }>;
  zoom: number;
  onZoom: (t: number) => void;
  /** The free area's width over its height. */
  aspect: number;
}) {
  const smaller = star.radius.value < sun.radius.value ? star : sun;
  return (
    <>
      <p className="text-sm font-medium">{comparisonSentence(star, sun)}</p>
      {/* On a phone the sentence alone, so the caption leaves the two in view. */}
      <p className="hidden text-[13px] leading-relaxed text-muted-foreground sm:block">
        Its radius is{" "}
        <span className="whitespace-nowrap text-foreground/90">{radiusLine(star.radius)}</span>.{" "}
        {radiusSource(star.radius, star.catalogs)}
      </p>
      <EstimatedType star={star} />
      <ZoomBar
        zoom={zoom}
        onZoom={onZoom}
        onStep={(factor) => onZoom(zoomBy(radii, aspect, zoom, factor))}
        zoomable={canZoom(radii, aspect)}
        magnification={magnification(radii, aspect, zoom)}
        smallerName={smaller.object.canonical_name}
        buttons
      />
    </>
  );
}
