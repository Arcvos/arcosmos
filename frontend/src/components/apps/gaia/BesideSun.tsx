// A picked star beside the Sun at their true relative size, as the size comparison draws the
// two, in the dialog its close-up opens in (StageDialog.tsx). Drawn from what the pick has
// asked for already: the star's object and the Sun's, with their classifications (CloseUp.tsx).
import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRightIcon } from "lucide-react";
import { cn } from "cn";
import { seedOf } from "#/components/apps/portrait/ObjectPortrait";
import { canZoom, magnification, zoomBy } from "#/components/apps/sizes/layout";
import {
  comparedBody,
  comparisonSentence,
  outcomeOf,
  radiusLine,
  radiusSource,
  type Drawn,
  type Side,
} from "#/components/apps/sizes/outcome";
import { SizeCanvas, type ComparedBody } from "#/components/apps/sizes/SizeCanvas";
import { EstimatedType, ZoomBar } from "#/components/apps/sizes/ZoomBar";
import type { Answer, CloseUp } from "./CloseUp";
import { StageDialog } from "./StageDialog";
import { PLAIN_BUTTON } from "./surface";

/** The pair as it's drawn, the Sun on the left, or why it can't be. */
type Pair =
  | {
      kind: "pair";
      sun: Drawn;
      star: Drawn;
      bodies: [ComparedBody, ComparedBody];
      radii: [number, number];
      seed: number;
    }
  | { kind: "problem"; title: string | null; text?: string };

/** The dialog's close button and the space around it, CSS pixels, in its top right corner. */
const CLOSE_BUTTON = 56;

/** An object as the size comparison reads it (sizes/outcome.ts). */
function sideOf({ id, body, classifications }: Extract<Answer, { status: "found" }>): Side {
  return { query: id, object: body, classifications };
}

/** Null until both have loaded. */
function pairOf(sunAnswer: Answer | null, starAnswer: Answer | null): Pair | null {
  for (const answer of [starAnswer, sunAnswer]) {
    if (answer?.status === "error") return { kind: "problem", title: null, text: answer.message };
  }
  if (sunAnswer?.status !== "found" || starAnswer?.status !== "found") return null;
  const star = outcomeOf(sideOf(starAnswer));
  const sun = outcomeOf(sideOf(sunAnswer));
  for (const o of [star, sun]) if (o.kind === "problem") return o;
  if (star.kind !== "body" || sun.kind !== "body") return null;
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
  closeUp: { answer, sun, retry },
  children,
}: {
  closeUp: CloseUp;
  children: React.ReactElement;
}) {
  // Memoized: new bodies would restart the drawing.
  const pair = useMemo(() => pairOf(sun, answer), [sun, answer]);
  const [zoom, setZoom] = useState(0);
  const [aspect, setAspect] = useState(1.6);
  const drawn = pair?.kind === "pair" ? pair : null;
  const object = answer?.status === "found" ? answer.body.data : null;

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
      waiting={pair === null ? "Loading the two" : null}
      title={object ? `Sun vs ${object.canonical_name}` : "Beside the Sun"}
    >
      {pair?.kind === "problem" && (
        <div className="flex flex-col gap-1.5 text-sm">
          {pair.title && <p className="font-medium">{pair.title}</p>}
          {pair.text && <p className="text-muted-foreground">{pair.text}</p>}
        </div>
      )}
      {drawn && <PairCaption pair={drawn} zoom={zoom} onZoom={setZoom} aspect={aspect} />}
      {object && pair?.kind !== "problem" && (
        <Link
          to="/apps/sizes"
          search={{ a: "Sun", b: object.id }}
          className={cn(PLAIN_BUTTON, "mt-1 gap-2")}
        >
          Full comparison
          <ArrowRightIcon className="size-4" />
        </Link>
      )}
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
      <p className="hidden text-xs leading-relaxed text-muted-foreground sm:block">
        Its radius is{" "}
        <span className="font-mono whitespace-nowrap text-foreground/85">
          {radiusLine(star.radius)}
        </span>
        . {radiusSource(star.radius, star.catalogs)}
      </p>
      <EstimatedType star={star} />
      {/* Out by its own inner margin, so it lines up with the text. */}
      <div className="-mx-1">
        <ZoomBar
          zoom={zoom}
          onZoom={onZoom}
          onStep={(factor) => onZoom(zoomBy(radii, aspect, zoom, factor))}
          zoomable={canZoom(radii, aspect)}
          magnification={magnification(radii, aspect, zoom)}
          smallerName={smaller.object.canonical_name}
        />
      </div>
    </>
  );
}
