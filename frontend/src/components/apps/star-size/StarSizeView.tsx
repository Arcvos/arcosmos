import { useMemo, useRef, useState } from "react";
import { cn } from "cn";
import type { CatalogInfo, Measurement } from "api/rpc";
import { catalogInProse, formatPublished, lightYearsText } from "#/components/apps/format";
import { useLabWords } from "#/components/labs/shell/LabWords";
import { listInProse } from "#/components/apps/head-text";
import { distanceSource } from "#/components/apps/lookup/summary";
import { seedOf } from "#/components/apps/portrait/ObjectPortrait";
import { outcomeOf, radiusLine, type Drawn } from "#/components/apps/sizes/outcome";
import { settled, stepAt } from "#/components/labs/engine";
import { ActivitySteps } from "#/components/labs/LabActivity";
import { LabHeadline, type Words } from "#/components/labs/LabHeadline";
import { LabStepBody } from "#/components/labs/LabStep";
import { LabCard } from "#/components/labs/shell/LabCard";
import { useLabPiece, useLabShell, useWide } from "#/components/labs/shell/LabFrame";
import { useAnswers } from "#/components/labs/useAnswers";
import { FINE_PRINT } from "#/components/ui/facts";
import type { viewChain } from "#/server/scale";
import { StarsInWords } from "./InWords";
import { situationOf, type Situation, type StarSizeLab, type StarSizeState } from "./lab";
import { atAGlance, measuresOf, type StarMeasures } from "./model";
import type { Measured } from "./moon";
import { Methods } from "./Methods";
import { Occultation } from "./Occultation";
import {
  isMoved,
  OCCULTED,
  ROWS,
  SAME_DISTANCE,
  SLOWED,
  STARS,
  type Show,
  type StarName,
} from "./rows";
import { StarsCanvas, type DrawnStar } from "./StarsCanvas";

/** The stars as the page's loader gives them, each as the API answered it. */
type Sides = Awaited<ReturnType<typeof viewChain>>["sides"];

/** A star the drawing can show, with what it's drawn from. */
interface Star {
  /** The name it was asked for by. */
  query: string;
  drawn: Drawn;
  measures: StarMeasures;
}

/**
 * The star size instrument in a lab's frame (routes/_lab.tsx), running an activity: stars in a
 * row as wide as they look from Earth, how far away each is, and then every star moved to the
 * same distance, where the widths drawn are the stars' true ones. Answering a step can move the
 * stars, so the drawing gives the answer before the words do. How wide a star really is isn't
 * on the page until a step shows it.
 *
 * Each step's words are a headline over the stars, with where the answer goes under them
 * (LabHeadline): they and the stars are all there is to the activity, and in a card at the
 * side or the foot they were out of the way (the user's call, 2026-12-20).
 */
export function StarSizeView({
  sides,
  state,
  lab,
  onStep,
}: {
  sides: Sides;
  /** The row and what it shows, as the step's address sets it. */
  state: StarSizeState;
  lab: StarSizeLab;
  /** Goes to the step at an index, from the drawing's keys. */
  onStep: (index: number) => void;
}) {
  const { chrome } = useLabShell();
  const words = useLabWords();
  const wide = useWide();
  const { stars, problems } = useMemo(() => starsOf(sides), [sides]);
  const seed = useMemo(() => seedOf(stars.map((s) => s.query).join("|")), [stars]);
  const situation = useMemo(() => situationOf(stars), [stars]);
  const drawnStars = useMemo(
    () => stars.map((star) => drawnStarOf(star, wide, situation)),
    [stars, wide, situation],
  );

  const { activity, link } = lab;
  const answers = useAnswers(`${lab.id}/${activity.id}`);
  const { index, step } = stepAt(activity, lab.index);
  const answered = step !== null && settled(answers.outcomes[step.id]);
  // The report stands over what the last step came to.
  const show = (answered || !step ? state.after : undefined) ?? state.show;
  const row = useMemo(() => ROWS[state.row].stars.map((name) => STARS.indexOf(name)), [state.row]);
  const [traveling, setTraveling] = useState(false);
  const report = step === null;
  // From a tablet up the report's card covers the stars, which stay where they were.
  const before = useRef<typeof chrome>([]);
  if (!report) before.current = chrome;

  if (problems.length > 0 || !situation) {
    return (
      <LabCard label="Why the stars can't be drawn" eyebrow="Can't draw the stars">
        {problems.length === 0 && (
          <p className="text-sm leading-relaxed text-foreground/85">
            A star's place on the sky, or a width measured with the Moon's edge, is missing.
          </p>
        )}
        {problems.map(({ title, text }) => (
          <p key={title} className="text-sm leading-relaxed text-foreground/85">
            <span className="font-semibold text-foreground">{title}.</span> {text}
          </p>
        ))}
      </LabCard>
    );
  }

  const inRow = row.map((i) => stars[i]);
  const occulted = stars[STARS.indexOf(OCCULTED)];
  const onKey = (by: number) => {
    const next = index + by;
    if (next >= 0 && next <= activity.steps.length) onStep(next);
  };
  const avoid = report && wide ? before.current : chrome;
  const quiet = report && wide;
  const name = nameOf(occulted);
  const drawing =
    show === "moon" ? (
      <Occultation
        name={name}
        look={occulted.drawn.look}
        fade={situation.moon.fade}
        seed={seed}
        avoid={avoid}
        wide={wide}
        quiet={quiet}
        label={`The Moon's dark edge passing over ${name}, slowed down ${SLOWED} times, beside how much of ${name}'s light reaches us as it goes`}
        onStep={onKey}
      />
    ) : show === "methods" ? (
      <Methods
        name={name}
        widths={situation.moon.widths}
        avoid={avoid}
        quiet={quiet}
        onStep={onKey}
      />
    ) : null;
  return (
    <>
      {drawing ?? (
        <StarsCanvas
          stars={drawnStars}
          row={row}
          moves={ROWS[state.row].moves}
          show={show}
          same={SAME_DISTANCE}
          traveling={traveling}
          onTravel={setTraveling}
          wide={wide}
          seed={seed}
          avoid={avoid}
          quiet={quiet}
          label={drawingLabel(inRow, show)}
          onStep={onKey}
        />
      )}
      <ActivitySteps
        activity={activity}
        index={index}
        answers={answers}
        link={link}
        place="center"
      />
      {report ? (
        <LabCard label="Your report" eyebrow={activity.title} place="center">
          <LabStepBody
            activity={activity}
            index={index}
            situation={situation}
            answers={answers}
            link={link}
            source={lab.source}
          />
        </LabCard>
      ) : (
        <>
          <LabHeadline
            activity={activity}
            index={index}
            situation={situation}
            answers={answers}
            link={link}
            moving={traveling && isMoved(show) ? movingWords(inRow) : null}
          />
          <Sources>
            {show === "moon"
              ? moonSource(occulted, situation.moon.measured)
              : show === "methods"
                ? `${name}'s limb-darkened widths, from JMDC: each published with its error.`
                : sourcesOf(inRow)}{" "}
            {words.link}
          </Sources>
          {words.drawer(() =>
            situation ? (
              <StarsInWords s={situation} row={state.row} show={show} same={SAME_DISTANCE} />
            ) : null,
          )}
        </>
      )}
    </>
  );
}

/** The stars that can be drawn as they look from Earth, and why any other can't be. */
function starsOf(sides: Sides) {
  const stars: Star[] = [];
  const problems: { title: string; text?: string }[] = [];
  for (const side of sides) {
    const outcome = outcomeOf(side);
    if (outcome.kind === "problem") {
      problems.push(outcome);
      continue;
    }
    const measures = measuresOf(outcome.object, outcome.radius);
    if (measures) stars.push({ query: side.query, drawn: outcome, measures });
    else {
      problems.push({
        title: `No one has measured how wide ${outcome.object.canonical_name} looks`,
        text: "Its size was worked out another way, so there is no angle to draw.",
      });
    }
  }
  return { stars, problems };
}

function drawnStarOf(star: Star, wide: boolean, situation: Situation | null): DrawnStar {
  const { drawn, measures } = star;
  const off = situation?.ecliptic[star.query as StarName] ?? NaN;
  const degrees = `${Math.abs(off).toFixed(1)}°`;
  const { radius, look, object, catalogs } = drawn;
  const suns = wide ? "Suns wide" : "Suns";
  const distance = lightYearsText(measures.distance);
  // radiusLine ends "± 54" or has no error; its unit is the Sun's radius, so the number is
  // how many Suns wide the star is too.
  const size = radiusLine(radius).replace(" R☉", "");
  return {
    name: object.canonical_name,
    look,
    mas: measures.mas,
    ly: measures.ly,
    spread: radius.relativeError ?? 0,
    size: `${atAGlance(radius.value, 3)} ${suns}`,
    withErrors: {
      width: `${formatPublished(measures.width)} ${measures.width.unit}`,
      distance: `${distance} ${wide ? "light-years" : "ly"}`,
      size: `${size} ${suns}`,
    },
    widthSource: widthSource(measures.width, catalogs),
    distanceSource: `${distance} light-years, from ${distanceSource(measures.distance, catalogs)}`,
    sizeSource: `A radius of ${radiusLine(radius)}, from that angle and that distance`,
    ecliptic: degrees,
    eclipticSource: `${degrees} ${off < 0 ? "south" : "north"} of the ecliptic of J2000, from its position`,
  };
}

/** What the drawing shows, for a screen reader. */
function drawingLabel(stars: Star[], show: Show) {
  const names = listInProse(stars.map(nameOf));
  if (show === "ecliptic") {
    return `${names} in a row, each as wide as it looks from Earth, with how far each is from the ecliptic`;
  }
  if (isMoved(show)) {
    return `${names} in a row at their true relative size, each as wide as it would look from ${SAME_DISTANCE} light-years away`;
  }
  return stars.length === 1
    ? `${names} as wide as it looks from Earth`
    : `${names} in a row, each as wide as it looks from Earth`;
}

/** Where the values come from, in one quiet line at the foot. */
function Sources({ children }: { children: React.ReactNode }) {
  const piece = useLabPiece();
  return (
    <p
      ref={piece}
      className={cn(FINE_PRINT, "absolute inset-x-4 bottom-3 z-10 text-center text-balance")}
    >
      {children}
    </p>
  );
}

/** Where a star's angle comes from, as published. */
function widthSource(m: Measurement, catalogs: CatalogInfo[]) {
  const paper = m.reference?.bibcode ? `, ${m.reference.bibcode}` : "";
  return `${formatPublished(m)} ${m.unit}, from ${catalogInProse(m.source.catalog, catalogs)}${paper}`;
}

/** The catalogs the angles and the distances come from, as one line. */
function sourcesOf(stars: Star[]) {
  const from = (pick: (m: StarMeasures) => Measurement) => {
    const names = stars.map(({ drawn, measures }) =>
      catalogInProse(pick(measures).source.catalog, drawn.catalogs),
    );
    return listInProse([...new Set(names)]);
  };
  // JMDC names the method; VLTI/AMBER combines the Very Large Telescope's telescopes.
  const combined = stars.every((s) => /interferometry|VLTI/.test(s.measures.width.basis ?? ""));
  const widths = `Widths measured${combined ? " by combining telescopes (interferometry)" : ""}`;
  const widthsFrom = from((m) => m.width);
  const distancesFrom = from((m) => m.distance);
  return widthsFrom === distancesFrom
    ? `${widths}. They and the distances are from ${widthsFrom}.`
    : `${widths}, from ${widthsFrom}. Distances from ${distancesFrom}.`;
}

/** Where the occultation's light curve comes from. */
function moonSource(star: Star, measured: Measured) {
  return `A simulation of ${nameOf(star)}'s light, from its width as measured with the Moon's edge in ${measured.year} (${measured.bibcode}, from JMDC). A real light curve also ripples, from diffraction at the Moon's edge.`;
}

/** While the stars move to one distance: what to watch for. */
function movingWords(stars: Star[]): Words {
  const nearer = stars.filter((s) => s.measures.ly < SAME_DISTANCE);
  const farther = stars.filter((s) => s.measures.ly >= SAME_DISTANCE);
  const both = stars.length === 2 ? "both" : "all";
  const named = (some: Star[]) => listInProse(some.map(nameOf));
  const out = `${named(nearer)} ${nearer.length === 1 ? "moves out and shrinks" : "move out and shrink"}.`;
  const into = `${named(farther)} ${farther.length === 1 ? "comes in and grows" : "come in and grow"}.`;
  return {
    lead: `Now put them ${both} ${SAME_DISTANCE} light-years away.`,
    text: [
      farther.length === 0
        ? `They ${both} move out and shrink, the nearer one the most.`
        : nearer.length === 0
          ? `They ${both} come in and grow, the farther one the most.`
          : `${out} ${into}`,
    ],
  };
}

const nameOf = (s: Star) => s.drawn.object.canonical_name;
