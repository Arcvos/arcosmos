import { useCallback, useMemo, useState } from "react";
import { inProse } from "#/components/apps/head-text";
import { RadiusBlock } from "#/components/apps/lookup/RadiusBlock";
import { summaryOfObject } from "#/components/apps/lookup/summary";
import { seedOf } from "#/components/apps/portrait/ObjectPortrait";
import { diameterText, type ArticleSide } from "#/components/apps/sizes/article";
import { outcomeOf, radiusLine, type Outcome } from "#/components/apps/sizes/outcome";
import { ratioAbout } from "#/components/apps/sizes/radius";
import type { PageLink } from "#/components/labs/LabStep";
import { LabCard } from "#/components/labs/shell/LabCard";
import { LabDrawer } from "#/components/labs/shell/LabDrawer";
import { useLabShell } from "#/components/labs/shell/LabFrame";
import { NoteCard, NoteChip, NoteTitle, NoteValues } from "#/components/labs/shell/LabNote";
import { LabSteps } from "#/components/labs/shell/LabSteps";
import type { viewChain } from "#/server/scale";
import { bodiesOf } from "./chain";
import { ChainCanvas, type ChainBody } from "./ChainCanvas";
import type { ScaleScene } from "./prototype";

/** The chain as the page's loader gives it: each body as the API answered it. */
export type Chain = Awaited<ReturnType<typeof viewChain>>;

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

  // The body whose details are open, kept while the drawer slides away.
  const [details, setDetails] = useState<{ index: number; open: boolean } | null>(null);
  const close = useCallback(() => setDetails((d) => d && { ...d, open: false }), []);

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
  const inScene = bodiesOf(scenes[index].scene);
  const shown = details ? bodies[details.index] : null;
  /** Each body's note in a scene, the scene's subject (the body it adds, last) the lead. */
  const notesIn = (s: number) => {
    const own = bodiesOf(scenes[s].scene);
    const lead = own[own.length - 1];
    return bodies.map((body, i) => (
      <BodyNote
        key={body.name}
        body={body}
        lead={i === lead}
        onOpen={() => setDetails({ index: i, open: true })}
      />
    ));
  };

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
        avoid={chrome}
      />
      <LabSteps
        steps={scenes.map((s, i) => ({ title: s.title, done: i < index }))}
        index={index}
        link={link}
        place="center"
        finish={finish}
      />
      <LabCard label="What this step shows" eyebrow="In this step">
        <p className="text-base leading-snug font-semibold">
          {sentenceOf(inScene.map((i) => bodies[i].drawn))}
        </p>
      </LabCard>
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
 * the first sentence of its summary, and a way to how its radius was measured); on a phone
 * a chip with its radius. Each opens the body's details.
 */
function BodyNote({ body, lead, onOpen }: { body: Body; lead: boolean; onOpen: () => void }) {
  const openLabel = `${body.name}: show its details`;
  const values: [string, string][] = [
    ["Radius", body.radius],
    ["Across", body.across],
  ];
  return (
    <>
      {lead ? (
        <NoteCard lead className="hidden md:flex">
          <div className="flex flex-col gap-1.5">
            <NoteTitle lead>{body.name}</NoteTitle>
            {body.summary[0] && (
              <p className="text-[13px] leading-normal text-foreground/80">{body.summary[0]}</p>
            )}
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

/** What the scene shows, in a sentence: a body's radius, or how many times wider the larger is. */
function sentenceOf(bodies: Drawn[]) {
  if (bodies.length === 1) {
    const [only] = bodies;
    return `${inProse(only.object.canonical_name, true)}'s radius is ${radiusLine(only.radius)}.`;
  }
  const [larger, smaller] = [...bodies].sort((a, b) => b.radius.value - a.radius.value);
  return `${inProse(larger.object.canonical_name, true)} is about ${ratioAbout(larger.radius, smaller.radius)} times as wide as ${inProse(smaller.object.canonical_name)}.`;
}
