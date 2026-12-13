import { useMemo } from "react";
import { ArrowLeftIcon, ArrowRightIcon } from "lucide-react";
import { cn } from "cn";
import { pathSegment, type ApiCall } from "#/components/apps/ApiCallsSheet";
import { inProse } from "#/components/apps/head-text";
import { seedOf } from "#/components/apps/portrait/ObjectPortrait";
import { outcomeOf, radiusLine, radiusSource, type Outcome } from "#/components/apps/sizes/outcome";
import { ratioAbout } from "#/components/apps/sizes/radius";
import { AppPage, PageBody, PanelPage, Viewport } from "#/components/apps/viewport/Viewport";
import {
  ViewportPanel,
  type HelpItem,
  type PanelHeader,
} from "#/components/apps/viewport/ViewportPanel";
import { Button } from "#/components/ui/button";
import type { viewChain } from "#/server/scale";
import { bodiesOf } from "./chain";
import { ChainCanvas, type ChainBody } from "./ChainCanvas";
import type { ScaleScene } from "./prototype";

/** The chain as the page's loader gives it: each body as the API answered it. */
export type Chain = Awaited<ReturnType<typeof viewChain>>;

type Drawn = Extract<Outcome, { kind: "body" }>;

/**
 * The scale instrument: the chain's bodies in a row at their true relative size, one scene
 * at a time (`scene`, from 0), the camera flying from each to the next. The inspector says
 * what the scene shows, its bodies' radii with their sources, and steps through the scenes
 * (`onScene`). If any body can't be drawn, the panel says which and why.
 */
export function ScaleView({
  chain,
  scenes,
  scene,
  onScene,
}: {
  chain: Chain;
  scenes: ScaleScene[];
  scene: number;
  onScene: (index: number) => void;
}) {
  const outcomes = useMemo(() => chain.sides.map(outcomeOf), [chain]);
  const drawn = outcomes.filter((o): o is Drawn => o.kind === "body");
  const bodies = useMemo(
    (): ChainBody[] =>
      outcomes.flatMap((o) =>
        o.kind === "body"
          ? [
              {
                name: o.object.canonical_name,
                radius: radiusLine(o.radius),
                value: o.radius.value,
                look: o.look,
              },
            ]
          : [],
      ),
    [outcomes],
  );
  const seed = useMemo(() => seedOf(bodies.map((b) => b.name).join("|")), [bodies]);
  const calls = callsOf(chain);
  const title = <PrototypeTitle />;

  if (drawn.length < outcomes.length) {
    const notices = outcomes.flatMap((o) =>
      o.kind === "problem"
        ? [{ tone: "error" as const, text: `${o.title}. ${o.text ?? ""}`.trim() }]
        : [],
    );
    return (
      <PanelPage
        pending={false}
        panel={
          <ViewportPanel inline search={title} pending={false} header={null} notices={notices} />
        }
      >
        <p className="text-sm text-muted-foreground">
          Every body of the chain must have a radius to be drawn.
        </p>
      </PanelPage>
    );
  }

  const index = Math.min(Math.max(scene, 0), scenes.length - 1);
  const shown = scenes[index];
  const inScene = bodiesOf(shown.scene).map((i) => drawn[i]);
  const header: PanelHeader = {
    eyebrow: `Scene ${index + 1} of ${scenes.length}`,
    heading: "Scale of the universe:",
    title: shown.title,
    facts: inScene.map((o) => ({
      label: o.object.canonical_name,
      value: radiusLine(o.radius),
      source: radiusSource(o.radius, o.catalogs),
    })),
    origin: chain.origin,
    calls,
  };

  return (
    <AppPage>
      <Viewport
        panel={
          <ViewportPanel search={title} pending={false} header={header} help={scaleHelp}>
            <SceneStepper
              scenes={scenes}
              index={index}
              sentence={sentenceOf(inScene)}
              onScene={onScene}
            />
          </ViewportPanel>
        }
      >
        <ChainCanvas
          bodies={bodies}
          scenes={scenes.map((s) => s.scene)}
          scene={index}
          seed={seed}
          onStep={(by) => {
            const next = index + by;
            if (next >= 0 && next < scenes.length) onScene(next);
          }}
        />
      </Viewport>
      <PageBody>
        <section className="flex max-w-3xl flex-col gap-2 text-sm text-muted-foreground">
          <h2 className="font-display text-base font-semibold text-foreground">
            A prototype, shown only in development
          </h2>
          <p>
            The size half of the scale-of-the-universe lab: each body at its true size, in a row,
            the camera pulling back from one scene to the next on a log scale. Radii are the size
            comparison&apos;s, as the API gives them; the planets wear NASA&apos;s maps, and the
            stars are drawn as the object lookup draws them.
          </p>
        </section>
      </PageBody>
    </AppPage>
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

/** The calls the page made: each body's object, then its classifications. */
function callsOf(chain: Chain): ApiCall[] {
  return chain.sides.flatMap((side): ApiCall[] => {
    const object: ApiCall = {
      label: side.query,
      path: `/objects/${pathSegment(side.query)}`,
      body: side.object,
    };
    if (!("data" in side.object) || !side.classifications) return [object];
    return [
      object,
      {
        label: `${side.query}'s classifications`,
        path: `/objects/${side.object.data.id}/classifications`,
        body: side.classifications,
      },
    ];
  });
}

function scaleHelp(): HelpItem[] {
  return [
    { keys: "→ ←", does: "Next and previous scene, with the drawing focused" },
    { keys: "Scroll", does: "Zoom about the pointer" },
    { keys: "Drag", does: "Move along the row" },
    { keys: "Pinch", does: "Zoom, on a touch screen" },
    { keys: "+ −", does: "Zoom in and out" },
    { keys: "0", does: "Back to the scene" },
  ];
}

/** The panel's top row: what this is, in place of a search box. */
function PrototypeTitle() {
  return (
    <div className="flex h-9 items-center gap-2 px-1">
      <span className="text-sm font-medium text-foreground">Scale of the universe</span>
      <span className="rounded-full border border-nebula/40 bg-nebula/15 px-2 py-0.5 text-[11px] font-medium text-nebula-soft">
        Prototype
      </span>
    </div>
  );
}

/** The scene's sentence, and steps back and forward through the scenes. */
function SceneStepper({
  scenes,
  index,
  sentence,
  onScene,
}: {
  scenes: ScaleScene[];
  index: number;
  sentence: string;
  onScene: (index: number) => void;
}) {
  const last = index === scenes.length - 1;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm leading-relaxed text-foreground/90">{sentence}</p>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={index === 0}
          onClick={() => onScene(index - 1)}
        >
          <ArrowLeftIcon data-icon="inline-start" />
          Back
        </Button>
        <ol className="flex flex-1 items-center justify-center gap-1.5">
          {scenes.map((s, i) => (
            <li key={s.title}>
              <button
                type="button"
                aria-label={`Scene ${i + 1}: ${s.title}`}
                aria-current={i === index ? "step" : undefined}
                title={s.title}
                onClick={() => onScene(i)}
                className={cn(
                  "block size-2 rounded-full transition-colors",
                  i === index ? "bg-nebula" : "bg-foreground/25 hover:bg-foreground/50",
                )}
              />
            </li>
          ))}
        </ol>
        <Button size="sm" disabled={last} onClick={() => onScene(index + 1)}>
          Next
          <ArrowRightIcon data-icon="inline-end" />
        </Button>
      </div>
    </div>
  );
}
