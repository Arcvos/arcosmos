import { roundToSignificant } from "@arcosmos/astronomy";
import { useCallback, useEffect, useMemo, useState } from "react";
import { cn } from "cn";
import { groupThousands } from "#/components/apps/format";
import { inProse, listInProse } from "#/components/apps/head-text";
import { RadiusBlock } from "#/components/apps/lookup/RadiusBlock";
import { summaryOfObject } from "#/components/apps/lookup/summary";
import { seedOf } from "#/components/apps/portrait/ObjectPortrait";
import {
  amount,
  diameterText,
  SOLAR_RADII_PER_AU,
  sunsPlace,
  type ArticleSide,
  type PlanetOrbit,
} from "#/components/apps/sizes/article";
import { outcomeOf, radiusLine, type Outcome } from "#/components/apps/sizes/outcome";
import { ratioAbout } from "#/components/apps/sizes/radius";
import { diagramPlanet } from "#/components/apps/system/orbits";
import { stepAt } from "#/components/labs/engine";
import { LabActivity } from "#/components/labs/LabActivity";
import type { PageLink } from "#/components/labs/LabStep";
import { LabCard } from "#/components/labs/shell/LabCard";
import { LabDrawer } from "#/components/labs/shell/LabDrawer";
import { useLabShell, useWide } from "#/components/labs/shell/LabFrame";
import { NoteCard, NoteChip, NoteTitle, NoteValues } from "#/components/labs/shell/LabNote";
import { LabSteps } from "#/components/labs/shell/LabSteps";
import { useAnswers } from "#/components/labs/useAnswers";
import type { viewChain, viewNeighbors } from "#/server/scale";
import { SELECT } from "#/components/ui/controls";
import { LINK_BUTTON } from "#/components/ui/looks";
import { bodiesOf, type Far, type Orbit } from "./chain";
import { ChainCanvas, type ChainBody, type Fact, type GulfFacts } from "./ChainCanvas";
import { finaleStars, finaleWords, type FinaleStars } from "./finale";
import { GaiaFinale, finalePick, type FinalePick } from "./GaiaFinale";
import { auInKm, gulfOf, inAu, largeInWords, lightTimeText, type Gulf } from "./gulf";
import { lightYearsInWords, situationOf, type ScaleLab } from "./lab";
import { isFinale, type ScaleScene } from "./prototype";

/**
 * The chain as the page's loader gives it: each body as the API answered it, and the system
 * whose planets' orbits it draws, if it asked for one.
 */
export type Chain = Awaited<ReturnType<typeof viewChain>>;

/** The stars around the Sun the finale draws as its own, as the loader gives them. */
export type Neighbors = Awaited<ReturnType<typeof viewNeighbors>>;

/** How long the finale takes to fade away, back to the chain's scenes, ms (GaiaFinale). */
const FINALE_LEAVE_MS = 700;

/** What the finale's sequence says, a line at a time. */
const FINALE_WORDS = finaleWords();

/**
 * The planets' orbits the chain draws, smallest first: each planet's semi-major axis as the
 * API gives it for the system asked for (the Solar System compilation's, from JPL), in au.
 */
function orbitsOf(answer: Chain["orbits"]): PlanetOrbit[] {
  if (!answer || "error" in answer) return [];
  return answer.data.stars
    .flatMap((star) => star.planets)
    .flatMap((planet) => {
      const drawn = diagramPlanet(planet);
      return drawn ? [{ name: drawn.name, au: drawn.a }] : [];
    })
    .sort((a, b) => a.au - b.au);
}

type Drawn = Extract<Outcome, { kind: "body" }>;

/** A body of the chain with what its note and details say of it. */
interface Body {
  drawn: Drawn;
  side: ArticleSide;
  name: string;
  radius: string;
  across: string;
  /** Its summary's sentences: what it is, how far, how large. */
  summary: string[];
}

/**
 * The scale instrument in a lab's frame (routes/_lab.tsx): the chain's bodies in a row at
 * their true relative size, one step (a scene) at a time, the camera flying from each to the
 * next. Each body has a note beside it, its radius and how far across it is; the scene's
 * subject, the body it adds, has the larger note, with what it is. A note opens its body's
 * details: its summary, and where its radius comes from. The step's card says what the scene
 * shows. If any body can't be drawn, the card says which and why.
 *
 * The scenes after the row say what they show on the drawing instead, by what they show it
 * with: the card in the corner was easy to miss (the user's call, 2026-12-15). A scene of
 * orbits puts a body in the Sun's place, the planets' orbits around it as the API gives them
 * (`chain.orbits`): its note says which orbits the body's surface would reach past, and gives
 * its radius in kilometers. On a phone, where the note is a chip, words by the orbits say it.
 * With the Sun itself there, it marks an orbit, and words beside its ruler say how far that is
 * in kilometers, and how many times Earth's.
 *
 * The gulf scene draws the Sun and a star at their true distance apart, the star placed by
 * the distance its page uses (gulf.ts). The ruler counts it out in kilometers from the orbit
 * marked before, then the drawing says how many times that orbit's distance it is, then the
 * years light takes, and that from there on distances are in light-years.
 *
 * The finale's scenes follow (GaiaFinale, finale.ts): the same two stars drawn by the Gaia
 * viewer's renderer among the stars around them (`neighbors`), out to the whole Galaxy, then
 * the Gaia viewer itself to explore. The chain's canvas stays on the gulf under them.
 *
 * It has two modes. On its own it plays its scenes and asks nothing. Handed a `lab`, it runs
 * an activity's steps: each opens its scene and asks its question on the step's card at the
 * right (LabActivity), so the cards at the corner go, and a body's details open at the left.
 */
export function ScaleView({
  chain,
  neighbors,
  scenes,
  scene,
  link,
  finish,
  onScene,
  lab,
}: {
  chain: Chain;
  /** The stars around the Sun, for the finale's scenes. */
  neighbors?: Neighbors;
  scenes: ScaleScene[];
  /** The scene shown, from 0. */
  scene: number;
  /** The page of the scene at an index. */
  link: (index: number) => PageLink;
  /** Where the last scene leads, and what its button says. */
  finish?: { link: PageLink; label: string };
  /** Goes to the scene at an index, or in a lab to the activity's step, from the drawing's keys. */
  onScene: (index: number) => void;
  /** An activity to run, its step's scene given as `scene`: on a lab's page. */
  lab?: ScaleLab;
}) {
  const { chrome } = useLabShell();
  const wide = useWide();
  const outcomes = useMemo(() => chain.sides.map(outcomeOf), [chain]);
  const { bodies, drawing } = useMemo(() => {
    const bodies = outcomes.flatMap((o, i): Body[] => {
      if (o.kind !== "body") return [];
      const result = chain.sides[i].classifications;
      const classifications = result && "data" in result ? result.data : [];
      const side: ArticleSide = {
        object: o.object,
        catalogs: o.catalogs,
        radius: o.radius,
        classifications,
        body: o.look.kind,
      };
      return [
        {
          drawn: o,
          side,
          name: o.object.canonical_name,
          radius: radiusLine(o.radius),
          across: diameterText(side),
          summary: summaryOfObject(o.object, o.catalogs, classifications),
        },
      ];
    });
    const drawing = bodies.map((b): ChainBody => ({
      name: b.name,
      radius: b.radius,
      value: b.drawn.radius.value,
      look: b.drawn.look,
    }));
    return { bodies, drawing };
  }, [chain, outcomes]);
  const seed = useMemo(() => seedOf(drawing.map((b) => b.name).join("|")), [drawing]);
  const planetOrbits = useMemo(() => orbitsOf(chain.orbits), [chain]);
  const orbits = useMemo(
    () => planetOrbits.map((o): Orbit => ({ name: o.name, radius: o.au * SOLAR_RADII_PER_AU })),
    [planetOrbits],
  );
  // Each star across a gulf, placed at its distance from the Sun.
  const gulfs = useMemo(() => {
    const across = new Map<number, { sun: number; gulf: Gulf | null }>();
    for (const { scene: sc } of scenes) {
      if (sc.kind !== "gulf" || !bodies[sc.star]) continue;
      const { object, catalogs } = bodies[sc.star].drawn;
      across.set(sc.star, { sun: sc.sun, gulf: gulfOf(object, catalogs) });
    }
    return across;
  }, [scenes, bodies]);
  const far = useMemo(
    () =>
      [...gulfs].flatMap(([star, { sun, gulf }]): Far[] =>
        gulf ? [{ body: star, from: sun, distance: gulf.radii }] : [],
      ),
    [gulfs],
  );
  const allGulfFacts = useGulfFacts(scenes, gulfs, planetOrbits);
  // On a phone a lab's card leaves the gulf a band, with room under the ruler for one fact: how
  // long light takes, which the pulse running it shows.
  const brief = lab !== undefined && !wide;
  const gulfFacts = useMemo(
    () =>
      allGulfFacts && brief
        ? { ...allGulfFacts, facts: [], light: allGulfFacts.light.slice(0, 1) }
        : allGulfFacts,
    [allGulfFacts, brief],
  );

  // The chain's own scenes, which its canvas draws; the finale's come after them.
  const chainScenes = useMemo(
    () => scenes.flatMap((s) => (isFinale(s.scene) ? [] : [s.scene])),
    [scenes],
  );
  const index = Math.min(Math.max(scene, 0), scenes.length - 1);
  const shownScene = scenes[index].scene;
  const finaleScene = isFinale(shownScene) ? shownScene : null;
  const finale = useFinale(scenes, bodies, gulfs, neighbors);
  // The finale stays a moment after going back to the chain's scenes, while it fades away,
  // in the stage it was in.
  const [finaleStage, setFinaleStage] = useState(finaleScene?.stage ?? null);
  useEffect(() => {
    if (finaleScene) {
      setFinaleStage(finaleScene.stage);
      return;
    }
    setPicked(null);
    const gone = window.setTimeout(() => setFinaleStage(null), FINALE_LEAVE_MS);
    return () => window.clearTimeout(gone);
  }, [finaleScene]);
  const [exploreControls, setExploreControls] = useState<HTMLElement | null>(null);
  const [picked, setPicked] = useState<FinalePick | null>(null);

  // A lab's step, or its report one past the last, and what it's checked against.
  const answers = useAnswers(lab ? `${lab.id}/${lab.activity.id}` : null);
  const stepIndex = lab ? stepAt(lab.activity, lab.index).index : 0;
  const asking = lab !== undefined;
  const situation = useMemo(
    () =>
      asking && bodies.length === chain.sides.length
        ? situationOf({
            sides: bodies.map(({ side }, i) => ({
              query: chain.sides[i].query,
              side,
              gulf: gulfOf(side.object, side.catalogs),
            })),
            orbits: planetOrbits,
            picked,
            year: new Date().getFullYear(),
          })
        : null,
    [asking, bodies, chain, planetOrbits, picked],
  );

  // The body whose details are open, kept while the drawer slides away.
  const [details, setDetails] = useState<{ index: number; open: boolean } | null>(null);
  const close = useCallback(() => setDetails((d) => d && { ...d, open: false }), []);

  const unplaced = [...gulfs].filter(([, { gulf }]) => !gulf).map(([star]) => bodies[star]);
  if (unplaced.length > 0) {
    return (
      <LabCard label="Why the chain can't be drawn" eyebrow="Can't draw the chain">
        {unplaced.map((body) => (
          <p key={body.name} className="text-sm leading-relaxed text-foreground/85">
            <span className="font-semibold text-foreground">
              {inProse(body.name, true)} has no distance to draw it at.
            </span>{" "}
            It needs a parallax good to 5 sigma, or a published distance.
          </p>
        ))}
      </LabCard>
    );
  }

  if (bodies.length < outcomes.length) {
    return (
      <LabCard label="Why the chain can't be drawn" eyebrow="Can't draw the chain">
        {outcomes.flatMap((o) =>
          o.kind === "problem"
            ? [
                <p key={o.query} className="text-sm leading-relaxed text-foreground/85">
                  <span className="font-semibold text-foreground">{o.title}.</span> {o.text}
                </p>,
              ]
            : [],
        )}
        <p className="text-sm text-muted-foreground">
          Every body of the chain must have a radius to be drawn.
        </p>
      </LabCard>
    );
  }

  // Under the finale's scenes, the chain's canvas stays on its last: the gulf.
  const chainIndex = Math.min(index, chainScenes.length - 1);
  const step = (by: number) => {
    const next = (lab ? stepIndex : index) + by;
    const last = lab ? lab.activity.steps.length : scenes.length - 1;
    if (next >= 0 && next <= last) onScene(next);
  };
  const current = chainScenes[chainIndex];
  const shown = details ? bodies[details.index] : null;
  /**
   * Each body's note in a scene, the scene's subject (the body it adds, last) the lead. A
   * body in the Sun's place also gives its radius in kilometers, as the orbits' distances are
   * given, and says which orbits its surface would reach past. A scene that measures an orbit notes no body: the
   * orbit is its subject, and a note only covered it.
   */
  const notesIn = (s: number) => {
    const sc = chainScenes[s];
    if (sc.kind === "orbits" && sc.mark) return bodies.map(() => null);
    const own = bodiesOf(sc);
    const lead = own[own.length - 1];
    const inPlace = sc.kind === "orbits" && sc.body !== sc.sun ? sc.body : null;
    return bodies.map((body, i) => (
      <BodyNote
        key={body.name}
        body={body}
        lead={i === lead}
        inKm={i === inPlace ? kmText(body.drawn) : undefined}
        says={i === inPlace ? placeSentences(body.drawn, planetOrbits) : undefined}
        onOpen={() => setDetails({ index: i, open: true })}
      />
    ));
  };
  /**
   * What a scene of orbits says on the drawing: how far the orbit it measures is, in
   * kilometers and against Earth's; for a body in the Sun's place, on a phone only, which
   * orbits it would reach past and how far (on a wider screen its note says so).
   */
  const wordsIn = (s: number): Fact[] | null => {
    const sc = chainScenes[s];
    // In a lab the step's card says it: beside that card there's no room for it but on the orbits.
    if (lab || sc.kind !== "orbits" || planetOrbits.length === 0) return null;
    if (sc.mark) return markFacts(bodies[sc.sun].drawn, planetOrbits, sc.mark);
    return wide ? null : placeFacts(bodies[sc.body].drawn, planetOrbits);
  };
  const onDrawing = finaleScene !== null || current.kind === "orbits" || current.kind === "gulf";
  const orbitsMissing =
    !finaleScene && (current.kind === "orbits" || current.kind === "gulf") && orbits.length === 0
      ? chain.orbits && "error" in chain.orbits
        ? chain.orbits.error.message
        : "The API gave no planets' orbits."
      : null;

  const drawn = (
    <>
      <ChainCanvas
        bodies={drawing}
        scenes={chainScenes}
        scene={chainIndex}
        seed={seed}
        onStep={step}
        notes={notesIn}
        words={wordsIn}
        orbits={orbits}
        far={far}
        gulf={gulfFacts}
        avoid={chrome}
      />
      {finaleStage && finale && "stars" in finale && (
        <GaiaFinale
          stage={finaleStage}
          leaving={!finaleScene}
          stars={finale.stars}
          distance={finale.distance}
          words={FINALE_WORDS}
          lab={lab !== undefined}
          controls={exploreControls}
          chosen={picked?.key ?? null}
          onStep={step}
          onPick={setPicked}
        />
      )}
    </>
  );
  const drawer = (
    <LabDrawer
      open={details?.open ?? false}
      title={shown?.name ?? ""}
      side={lab ? "left" : "right"}
      onClose={close}
    >
      {shown && (
        <>
          {shown.summary.map((sentence) => (
            <p key={sentence} className="text-sm leading-relaxed text-foreground/85">
              {sentence}
            </p>
          ))}
          <RadiusBlock
            object={shown.side.object}
            catalogs={shown.side.catalogs}
            whiteDwarf={false}
          />
        </>
      )}
    </LabDrawer>
  );
  const exploring =
    finaleScene?.stage === "explore" && !(lab && stepIndex === lab.activity.steps.length);
  const pickedStar = exploring && picked && (
    <p className="text-sm leading-snug">
      <span className="font-semibold text-foreground">{picked.name}</span>
      {picked.lightYears !== null && (
        <span className="text-muted-foreground">
          , about {lightYearsInWords(picked.lightYears)} light-years from the Sun
        </span>
      )}
    </p>
  );
  const starsProblem = finaleScene && finale && "problem" in finale ? finale.problem : null;

  if (lab) {
    const trouble =
      starsProblem ?? (orbitsMissing && `The planets' orbits couldn't be drawn: ${orbitsMissing}`);
    return (
      <>
        <LabActivity
          activity={lab.activity}
          index={stepIndex}
          situation={situation}
          answers={answers}
          link={lab.link}
          source={lab.source}
          drawing={drawn}
          answerWith={
            exploring && finale && "stars" in finale ? (
              <StarMenu stars={finale.stars} picked={picked} onPick={setPicked} />
            ) : undefined
          }
          picked={pickedStar && <div role="status">{pickedStar}</div>}
        >
          {trouble && <p className="text-sm leading-relaxed text-muted-foreground">{trouble}</p>}
        </LabActivity>
        {drawer}
      </>
    );
  }

  return (
    <>
      {drawn}
      <LabSteps
        steps={scenes.map((s, i) => ({ title: s.title, done: i < index }))}
        index={index}
        link={link}
        place="center"
        finish={finish}
      />
      {!onDrawing && (
        <LabCard label="What this step shows" eyebrow="In this step">
          <p className="text-base leading-snug font-semibold">
            {sentenceOf(bodiesOf(current).map((i) => bodies[i].drawn))}
          </p>
        </LabCard>
      )}
      {finaleScene?.stage === "explore" && finale && "stars" in finale && (
        <LabCard label="Explore the galaxy" eyebrow="Explore">
          <p className="text-sm leading-relaxed text-foreground/85">
            The Milky Way map is yours now. Drag to look around, scroll or pinch to zoom, and pick a
            star to see what it is. The Milky Way button takes you out to the whole Galaxy and back.
          </p>
          <div
            ref={setExploreControls}
            role="group"
            aria-label="The map's view"
            className="flex flex-wrap items-center gap-1 empty:hidden"
          />
          {pickedStar}
        </LabCard>
      )}
      {starsProblem && (
        <LabCard label="Why the stars can't be drawn" eyebrow="Can't draw the stars">
          <p className="text-sm leading-relaxed text-foreground/85">{starsProblem}</p>
        </LabCard>
      )}
      {orbitsMissing && (
        <LabCard label="Why the orbits aren't drawn" eyebrow="In this step">
          <p className="text-sm text-muted-foreground">
            The planets' orbits couldn't be drawn: {orbitsMissing}
          </p>
        </LabCard>
      )}
      {drawer}
    </>
  );
}

/**
 * A body's note: on a wider screen a card with its radius and diameter (the subject's with
 * the first sentence of its summary, or what the scene says of it, and a way to how its radius
 * was measured); on a phone a chip with its radius. Each opens the body's details.
 */
function BodyNote({
  body,
  lead,
  inKm,
  says,
  onOpen,
}: {
  body: Body;
  lead: boolean;
  /** Its radius in kilometers, for a body in the Sun's place. */
  inKm?: string;
  /** What the scene says of it, in place of its summary. */
  says?: string[];
  onOpen: () => void;
}) {
  const openLabel = `${body.name}: show its details`;
  const values: [string, string][] = [
    ["Radius", body.radius],
    ...(inKm ? [["In km", inKm] as [string, string]] : []),
    ["Across", body.across],
  ];
  const sentences = says ?? body.summary.slice(0, 1);
  return (
    <>
      {lead ? (
        <NoteCard lead className="hidden md:flex">
          <div className="flex flex-col gap-1.5">
            <NoteTitle lead>{body.name}</NoteTitle>
            {sentences.map((sentence) => (
              <p key={sentence} className="text-xs leading-normal text-foreground/85">
                {sentence}
              </p>
            ))}
          </div>
          <div className="h-px bg-foreground/10" />
          <NoteValues rows={values} />
          <button type="button" onClick={onOpen} className={cn(LINK_BUTTON, "self-start text-xs")}>
            How this was measured
          </button>
        </NoteCard>
      ) : (
        <NoteCard onOpen={onOpen} openLabel={openLabel} className="hidden md:flex">
          <NoteTitle>{body.name}</NoteTitle>
          <NoteValues rows={values} />
        </NoteCard>
      )}
      <NoteChip
        lead={lead}
        title={body.name}
        value={body.radius}
        onOpen={onOpen}
        openLabel={openLabel}
        className="md:hidden"
      />
    </>
  );
}

/**
 * The finale's stars (finale.ts, finaleStars), from the stars around the Sun the page loaded,
 * the star across the gulf among them, and the distance between the two as the gulf's light
 * headline gives it; or why they can't be drawn. Null without a finale.
 */
function useFinale(
  scenes: ScaleScene[],
  bodies: Body[],
  gulfs: Map<number, { gulf: Gulf | null }>,
  neighbors: Neighbors | undefined,
) {
  return useMemo((): { stars: FinaleStars; distance: string } | { problem: string } | null => {
    const spec = scenes.map((s) => s.scene).find(isFinale);
    if (!spec) return null;
    const body = bodies[spec.star];
    const gulf = gulfs.get(spec.star)?.gulf;
    if (!body || !gulf)
      return { problem: "The star across the gulf has no distance to draw it at." };
    if (!neighbors) return { problem: "The stars around the Sun weren't loaded." };
    const { first, bright } = neighbors;
    if ("error" in first) {
      return { problem: `The stars around the Sun couldn't be loaded: ${first.error.message}` };
    }
    const stars = finaleStars(first, "error" in bright ? null : bright, body.drawn.object.id);
    if (!stars) {
      const { value, unit } = first.metadata.query.radius;
      return {
        problem: `${inProse(body.name, true)} isn't among the stars the API gives within ${value} ${unit} of the Sun.`,
      };
    }
    return { stars, distance: `${roundToSignificant(gulf.years, 3)} light-years` };
  }, [scenes, bodies, gulfs, neighbors]);
}

/**
 * What the gulf scene shows once the view settles on it: what its ruler measures (the scene's
 * `ruler`), then the distance in words and how many times the orbit the ruler grew from it is
 * (the one the scene before marked), then how long light takes to cross, beside how long
 * sunlight takes to reach that orbit, and that this is why distances between stars are given in
 * light-years. Null without a gulf scene, or its star's distance.
 */
function useGulfFacts(
  scenes: ScaleScene[],
  gulfs: Map<number, { gulf: Gulf | null }>,
  orbits: PlanetOrbit[],
): GulfFacts | null {
  return useMemo(() => {
    const at = scenes.findIndex((s) => s.scene.kind === "gulf");
    const found = scenes[at];
    const scene = found?.scene;
    const gulf = scene?.kind === "gulf" ? gulfs.get(scene.star)?.gulf : null;
    if (!gulf) return null;
    const before = scenes
      .slice(0, at)
      .map((s) => s.scene)
      .reverse()
      .find((s) => s.kind === "orbits" && s.mark !== undefined);
    const from = before?.kind === "orbits" ? orbits.find((o) => o.name === before.mark) : undefined;
    const times = from
      ? `about ${groupThousands(roundToSignificant(inAu(gulf.radii) / from.au, 2))} times ${from.name}'s distance from the Sun`
      : "the distance from the Sun";
    const sunlight = from ? ` Sunlight reaches ${from.name} in ${lightTimeText(from.au)}.` : "";
    const years = roundToSignificant(gulf.years, 3);
    return {
      title: found.ruler,
      distance: gulf.km,
      facts: [{ figure: `${gulf.kmWords.replace(/^about /, "")} km`, words: times }],
      years: gulf.years,
      light: [
        {
          figure: `${years} years`,
          words: `Even light, the fastest thing there is, takes that long to cross it.${sunlight}`,
        },
        {
          figure: `${years} light-years`,
          words:
            "Out here kilometers stop helping, so distances between stars are measured in light-years: how far light travels in a year.",
        },
      ],
    };
  }, [scenes, gulfs, orbits]);
}

/**
 * How far the orbit marked is from the Sun, in kilometers, and how many times Earth's: the
 * words beside the ruler, which gives the kilometers in full.
 */
function markFacts(sun: Drawn, orbits: PlanetOrbit[], mark: string): Fact[] | null {
  const marked = orbits.find((o) => o.name === mark);
  if (!marked) return null;
  const km = largeInWords(auInKm(marked.au)).replace(/^about /, "");
  const earth = orbits.find((o) => o.name === "Earth");
  const times =
    earth && earth !== marked
      ? `, about ${groupThousands(roundToSignificant(marked.au / earth.au, 2))} times Earth's`
      : "";
  return [
    {
      figure: `${km} km`,
      words: `${marked.name}'s average distance from ${inProse(sun.object.canonical_name)}${times}`,
    },
  ];
}

/**
 * A body's radius in kilometers, rounded to its uncertainty as the size comparison's article
 * rounds a length: "548 ± 38 million km".
 */
function kmText(body: Drawn) {
  const km = auInKm(inAu(body.radius.value));
  const error = body.radius.relativeError || null;
  return error ? `${amount(km, error, 4).full} km` : `about ${amount(km, null, 3).text} km`;
}

/** An orbit's distance from the Sun in words, as a body's place is given: "778 million km". */
const orbitKm = (p: PlanetOrbit) => `${amount(auInKm(p.au), null, 3).text} km`;

/**
 * Where a body's surface would reach in the Sun's place, against the planets' orbits, worked
 * out as the size comparison's article does (sunsPlace): which orbits it would reach past,
 * and how far toward the next.
 */
function reachOf(body: Drawn, orbits: PlanetOrbit[]) {
  const { au, passed, maybe, next } = sunsPlace(body.radius, orbits);
  const orbitOf = (p: PlanetOrbit) => `${p.name}'s orbit (${orbitKm(p)})`;
  const toward =
    maybe.length > 0
      ? `perhaps as far as ${listInProse(maybe.map(orbitOf))}`
      : next
        ? `about ${Math.round((au / next.au) * 100)}% of the way to ${orbitOf(next)}`
        : "beyond every planet's orbit";
  return { name: inProse(body.object.canonical_name, true), passed, toward };
}

/** What a body's note says in the Sun's place: which orbits it would reach past, and how far. */
function placeSentences(body: Drawn, orbits: PlanetOrbit[]): string[] | undefined {
  if (orbits.length === 0) return undefined;
  const { name, passed, toward } = reachOf(body, orbits);
  const reach =
    passed.length > 0
      ? `In the Sun's place, ${name} would reach past the ${passed.length === 1 ? "orbit" : "orbits"} of ${listInProse(passed.map((p) => p.name))}.`
      : `In the Sun's place, ${name} would reach past no planet's orbit.`;
  return [reach, `Its surface would be ${toward}.`];
}

/**
 * The same as words on the drawing, for a phone: the planets whose orbits would be inside
 * the body, then where its surface would be, with its uncertainty.
 */
function placeFacts(body: Drawn, orbits: PlanetOrbit[]): Fact[] {
  const { name, passed, toward } = reachOf(body, orbits);
  const inside = `inside ${name}, were it in the Sun's place`;
  return [
    passed.length > 0
      ? {
          figure: listInProse(passed.map((p) => p.name)),
          words: `${passed.length === 1 ? "would orbit" : "would all orbit"} ${inside}`,
        }
      : { figure: "No planet", words: `would orbit ${inside}` },
    { figure: kmText(body), words: `from its center to its surface, ${toward}` },
  ];
}

/** What the scene shows, in a sentence: a body's radius, or how many times wider the larger is. */
function sentenceOf(bodies: Drawn[]) {
  if (bodies.length === 1) {
    const [only] = bodies;
    return `${inProse(only.object.canonical_name, true)}'s radius is ${radiusLine(only.radius)}.`;
  }
  const [larger, smaller] = [...bodies].sort((a, b) => b.radius.value - a.radius.value);
  return `${inProse(larger.object.canonical_name, true)} is about ${ratioAbout(larger.radius, smaller.radius)} times as wide as ${inProse(smaller.object.canonical_name)}.`;
}

/**
 * The map's own stars by name, for whoever can't click one: the nearest and the sky's brightest.
 * Their distances show once one is picked, as on the map.
 */
function StarMenu({
  stars,
  picked,
  onPick,
}: {
  stars: FinaleStars;
  picked: FinalePick | null;
  onPick: (picked: FinalePick | null) => void;
}) {
  const named = useMemo(
    () => [...stars.all].sort((a, b) => a.label.localeCompare(b.label, "en")),
    [stars],
  );
  return (
    <label className="flex items-center gap-2 text-xs text-muted-foreground">
      <span className="shrink-0">Or by name</span>
      <select
        value={picked?.key ?? ""}
        onChange={(event) => {
          const star = named.find((s) => s.key === event.target.value);
          onPick(star ? finalePick(star) : null);
        }}
        className={cn(SELECT, "h-8.5 min-w-0 flex-1 text-xs")}
      >
        <option value="">Choose a star…</option>
        {named.map((star) => (
          <option key={star.key} value={star.key}>
            {star.label}
          </option>
        ))}
      </select>
    </label>
  );
}
