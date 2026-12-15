import { ASTRONOMICAL_UNIT, roundToSignificant } from "@arcosmos/astronomy";
import { useCallback, useMemo, useState } from "react";
import { inProse, listInProse } from "#/components/apps/head-text";
import { RadiusBlock } from "#/components/apps/lookup/RadiusBlock";
import { summaryOfObject } from "#/components/apps/lookup/summary";
import { seedOf } from "#/components/apps/portrait/ObjectPortrait";
import {
  diameterText,
  SOLAR_RADII_PER_AU,
  sunsPlace,
  type ArticleSide,
  type PlanetOrbit,
} from "#/components/apps/sizes/article";
import { outcomeOf, radiusLine, type Outcome } from "#/components/apps/sizes/outcome";
import { ratioAbout } from "#/components/apps/sizes/radius";
import { diagramPlanet } from "#/components/apps/system/orbits";
import type { PageLink } from "#/components/labs/LabStep";
import { LabCard } from "#/components/labs/shell/LabCard";
import { LabDrawer } from "#/components/labs/shell/LabDrawer";
import { useLabShell, useWide } from "#/components/labs/shell/LabFrame";
import { NoteCard, NoteChip, NoteTitle, NoteValues } from "#/components/labs/shell/LabNote";
import { LabSteps } from "#/components/labs/shell/LabSteps";
import type { viewChain } from "#/server/scale";
import { bodiesOf, type Far, type Orbit } from "./chain";
import { ChainCanvas, type ChainBody, type Fact, type GulfFacts } from "./ChainCanvas";
import { gulfOf, largeInWords, lightTimeText, type Gulf } from "./gulf";
import type { ScaleScene } from "./prototype";

/**
 * The chain as the page's loader gives it: each body as the API answered it, and the system
 * whose planets' orbits it draws, if it asked for one.
 */
export type Chain = Awaited<ReturnType<typeof viewChain>>;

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
 * its radius in au. On a phone, where the note is a chip, words by the orbits say it. With the
 * Sun itself there, it marks an orbit, and words under its ruler say how far that is in
 * kilometers.
 *
 * The gulf scene draws the Sun and a star at their true distance apart, the star placed by
 * the distance its page uses (gulf.ts). The ruler gives that distance, and the drawing counts
 * it out in Earth–Sun distances, then kilometers, then the years light takes.
 */
export function ScaleView({
  chain,
  scenes,
  scene,
  link,
  finish,
  onScene,
}: {
  chain: Chain;
  scenes: ScaleScene[];
  /** The scene shown, from 0. */
  scene: number;
  /** The page of the scene at an index. */
  link: (index: number) => PageLink;
  /** Where the last scene leads, and what its button says. */
  finish?: { link: PageLink; label: string };
  /** Goes to the scene at an index, from the drawing's keys. */
  onScene: (index: number) => void;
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
  const gulfFacts = useGulfFacts(scenes, gulfs, planetOrbits);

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

  const index = Math.min(Math.max(scene, 0), scenes.length - 1);
  const current = scenes[index].scene;
  const shown = details ? bodies[details.index] : null;
  /**
   * Each body's note in a scene, the scene's subject (the body it adds, last) the lead. A
   * body in the Sun's place also gives its radius in au, the orbits' unit, and says which
   * orbits its surface would reach past. A scene that measures an orbit notes no body: the
   * orbit is its subject, and a note only covered it.
   */
  const notesIn = (s: number) => {
    const sc = scenes[s].scene;
    if (sc.kind === "orbits" && sc.mark) return bodies.map(() => null);
    const own = bodiesOf(sc);
    const lead = own[own.length - 1];
    const inPlace = sc.kind === "orbits" && sc.body !== sc.sun ? sc.body : null;
    return bodies.map((body, i) => (
      <BodyNote
        key={body.name}
        body={body}
        lead={i === lead}
        inAu={i === inPlace ? auText(body.drawn) : undefined}
        says={i === inPlace ? placeSentences(body.drawn, planetOrbits) : undefined}
        onOpen={() => setDetails({ index: i, open: true })}
      />
    ));
  };
  /**
   * What a scene of orbits says on the drawing: how far the orbit it measures is, in
   * kilometers; for a body in the Sun's place, on a phone only, which orbits it would reach
   * past and how far (on a wider screen its note says so).
   */
  const wordsIn = (s: number): Fact[] | null => {
    const sc = scenes[s].scene;
    if (sc.kind !== "orbits" || planetOrbits.length === 0) return null;
    if (sc.mark) return markFacts(bodies[sc.sun].drawn, planetOrbits, sc.mark);
    return wide ? null : placeFacts(bodies[sc.body].drawn, planetOrbits);
  };
  const onDrawing = current.kind === "orbits" || current.kind === "gulf";
  const orbitsMissing =
    (current.kind === "orbits" || current.kind === "gulf") && orbits.length === 0
      ? chain.orbits && "error" in chain.orbits
        ? chain.orbits.error.message
        : "The API gave no planets' orbits."
      : null;

  return (
    <>
      <ChainCanvas
        bodies={drawing}
        scenes={scenes.map((s) => s.scene)}
        scene={index}
        seed={seed}
        onStep={(by) => {
          const next = index + by;
          if (next >= 0 && next < scenes.length) onScene(next);
        }}
        notes={notesIn}
        words={wordsIn}
        orbits={orbits}
        far={far}
        gulf={gulfFacts}
        avoid={chrome}
      />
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
      {orbitsMissing && (
        <LabCard label="Why the orbits aren't drawn" eyebrow="In this step">
          <p className="text-sm text-muted-foreground">
            The planets' orbits couldn't be drawn: {orbitsMissing}
          </p>
        </LabCard>
      )}
      <LabDrawer open={details?.open ?? false} title={shown?.name ?? ""} onClose={close}>
        {shown && (
          <>
            {shown.summary.map((sentence) => (
              <p key={sentence} className="text-sm leading-relaxed text-foreground/85">
                {sentence}
              </p>
            ))}
            <RadiusBlock object={shown.side.object} catalogs={shown.side.catalogs} />
          </>
        )}
      </LabDrawer>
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
  inAu,
  says,
  onOpen,
}: {
  body: Body;
  lead: boolean;
  /** Its radius in au, for a body in the Sun's place. */
  inAu?: string;
  /** What the scene says of it, in place of its summary. */
  says?: string[];
  onOpen: () => void;
}) {
  const openLabel = `${body.name}: show its details`;
  const values: [string, string][] = [
    ["Radius", body.radius],
    ...(inAu ? [["In au", inAu] as [string, string]] : []),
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
              <p key={sentence} className="text-[13px] leading-normal text-foreground/80">
                {sentence}
              </p>
            ))}
          </div>
          <div className="h-px bg-foreground/10" />
          <NoteValues rows={values} />
          <button
            type="button"
            onClick={onOpen}
            className="self-start text-xs text-nebula-soft underline-offset-3 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          >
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
 * What the gulf scene shows once the view settles on it: what its ruler measures (the scene's
 * `ruler`), how many Earth–Sun distances away
 * the star is, the same in kilometers, then how long light takes to cross, beside how long
 * sunlight takes to reach Earth. Null without a gulf scene, or its star's distance.
 */
function useGulfFacts(
  scenes: ScaleScene[],
  gulfs: Map<number, { gulf: Gulf | null }>,
  orbits: PlanetOrbit[],
): GulfFacts | null {
  return useMemo(() => {
    const found = scenes.find((s) => s.scene.kind === "gulf");
    const scene = found?.scene;
    const gulf = scene?.kind === "gulf" ? gulfs.get(scene.star)?.gulf : null;
    if (!gulf) return null;
    const earth = orbits.find((o) => o.name === "Earth");
    const sunlight = earth ? ` Sunlight reaches Earth in ${lightTimeText(earth.au)}.` : "";
    return {
      title: found?.ruler,
      distance: gulf.au,
      facts: [
        { figure: `${gulf.auValue} times`, words: "the distance from Earth to the Sun" },
        { figure: `${gulf.km} km`, words: `${gulf.kmWords} kilometers` },
      ],
      years: gulf.years,
      light: {
        figure: `${roundToSignificant(gulf.years, 3)} years`,
        words: `Even light, the fastest thing there is, takes that long to cross it.${sunlight}`,
      },
    };
  }, [scenes, gulfs, orbits]);
}

/**
 * How far the orbit marked is from the Sun, in kilometers and astronomical units: the words
 * under the ruler, which gives the au to three digits, as the orbits are written here.
 */
function markFacts(sun: Drawn, orbits: PlanetOrbit[], mark: string): Fact[] | null {
  const marked = orbits.find((o) => o.name === mark);
  if (!marked) return null;
  const km = largeInWords((marked.au * ASTRONOMICAL_UNIT) / 1000, 4).replace(/^about /, "");
  const au = marked.au.toPrecision(3);
  const units = au === "1.00" ? "one astronomical unit (au)" : `${au} astronomical units (au)`;
  return [
    {
      figure: `${km} km`,
      words: `${marked.name}'s average distance from ${inProse(sun.object.canonical_name)}: ${units}`,
    },
  ];
}

/** A body's radius in au, rounded to its uncertainty, as its radius is printed: "3.66 au ± 0.25". */
function auText(body: Drawn) {
  const { where, error } = sunsPlace(body.radius);
  return error ? `${where} au ± ${error}` : `${where} au`;
}

/**
 * Where a body's surface would reach in the Sun's place, against the planets' orbits, worked
 * out as the size comparison's article does (sunsPlace): which orbits it would reach past,
 * and how far toward the next.
 */
function reachOf(body: Drawn, orbits: PlanetOrbit[]) {
  const { au, passed, maybe, next } = sunsPlace(body.radius, orbits);
  const orbitOf = (p: PlanetOrbit) => `${p.name}'s orbit (${p.au.toPrecision(3)} au)`;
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
    { figure: auText(body), words: `from its center to its surface, ${toward}` },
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
