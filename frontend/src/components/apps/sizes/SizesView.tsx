import { useMemo, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import type { Candidate, CatalogInfo, Suggestion } from "api/rpc";
import {
  ArrowLeftRightIcon,
  ArrowRightIcon,
  CircleAlertIcon,
  MinusIcon,
  PlusIcon,
  RotateCcwIcon,
} from "lucide-react";
import { pathSegment, type ApiCall } from "#/components/apps/ApiCallsSheet";
import { catalogShortName, objectTypeLabel } from "#/components/apps/format";
import { inProse } from "#/components/apps/head-text";
import { NameCompletionBox } from "#/components/apps/NameCompletion";
import { RadiusBlock } from "#/components/apps/lookup/RadiusBlock";
import type { ObjectData } from "#/components/apps/lookup/types";
import { seedOf } from "#/components/apps/portrait/ObjectPortrait";
import { isSun, portraitOf } from "#/components/apps/portrait/portrait";
import type { BodyLook } from "#/components/apps/portrait/renderer";
import { Hint, ObjectLink, PanelHeading, TypeBadge } from "#/components/apps/parts";
import { AppPage, PageBody, PanelPage, Viewport } from "#/components/apps/viewport/Viewport";
import {
  SubmitButton,
  ViewportPanel,
  type ExampleLink,
  type HelpItem,
  type PanelHeader,
} from "#/components/apps/viewport/ViewportPanel";
import { Alert, AlertDescription, AlertTitle } from "#/components/ui/alert";
import { Button } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "#/components/ui/input-group";
import type { ShareImage } from "#/lib/share-images";
import type { ComparisonGroup } from "#/server/comparisons";
import type { ComparisonPage } from "#/server/object-pages";
import type { compareSizes } from "#/server/sizes";
import { comparisonArticle, type ArticleSide, type ComparisonArticle } from "./article";
import { ArticleView } from "./ArticleView";
import { canZoom, magnification, zoomBy } from "./layout";
import { pairOfPath, relatedComparisons } from "./related";
import { planetSpec, WORLD_LABEL, type PlanetSpec } from "./planet";
import { SizeCanvas, type ComparedBody } from "./SizeCanvas";
import {
  EARTH_RADIUS_KM,
  SOLAR_RADIUS_KM,
  missingPlanetRadiusReason,
  missingRadiusReason,
  modelPipeline,
  planetRadius,
  radiusEvidence,
  radiusText,
  ratioAbout,
  ratioText,
  starRadius,
  type Radius,
  type RatioRounding,
} from "./radius";

export type Comparison = Awaited<ReturnType<typeof compareSizes>>;
type Side = Comparison["stars"][number];

/** A pair the panel offers while it shows the default comparison. */
export interface PairExample {
  a: string;
  b: string;
  shows: string;
}

/** What one side of the comparison came to: a star or a planet with a radius, or why not. */
type Outcome =
  | {
      kind: "body";
      object: ObjectData;
      catalogs: CatalogInfo[];
      radius: Radius;
      look: BodyLook;
    }
  | {
      kind: "problem";
      query: string;
      title: string;
      text?: string;
      candidates?: Candidate[];
      /** Names that look like a query nothing matched, offered as "Did you mean". */
      suggestions?: Suggestion[];
    };

function outcomeOf(side: Side): Outcome {
  const { query, object: body } = side;
  if ("error" in body) {
    const error = body.error;
    if (error.code === "ambiguous_identifier") {
      return {
        kind: "problem",
        query,
        title: `“${query}” names several objects`,
        text: "Pick the one you mean:",
        candidates: error.details.candidates,
      };
    }
    if (error.code === "not_found") {
      return {
        kind: "problem",
        query,
        title: `No object is known by “${query}”`,
        text: "Names are matched ignoring case, spacing, punctuation and common spelling variants. Designations need their catalog prefix, such as HD 10700.",
        suggestions: error.details?.suggestions,
      };
    }
    return {
      kind: "problem",
      query,
      title: `“${query}” couldn't be looked up`,
      text: error.message,
    };
  }
  const object = body.data;
  const catalogs = body.metadata.catalogs;
  const name = object.canonical_name;
  if (object.object_type === "planet") {
    const radius = planetRadius(object);
    if (!radius) {
      return {
        kind: "problem",
        query,
        title: `${name}'s size hasn't been measured`,
        text: missingPlanetRadiusReason(object),
      };
    }
    const planet = planetSpec(object, (radius.value * SOLAR_RADIUS_KM) / EARTH_RADIUS_KM);
    return { kind: "body", object, catalogs, radius, look: { kind: "planet", planet } };
  }
  const classifications =
    side.classifications && "data" in side.classifications ? side.classifications.data : [];
  const radius = starRadius(object, isSun(object));
  const portrait = portraitOf(object, classifications, (id) => catalogShortName(id, catalogs));
  if (portrait?.kind !== "stars") {
    const type = objectTypeLabel(object.object_type).toLowerCase();
    return {
      kind: "problem",
      query,
      title: `${name} isn't a star or a planet`,
      text:
        object.object_type === null
          ? "No catalog says what kind of object it is. The comparison draws stars and planets."
          : `It's ${withArticle(type)}. The comparison draws stars and planets.`,
    };
  }
  if (!radius) {
    return {
      kind: "problem",
      query,
      title: `No radius is known for ${name}`,
      text: missingRadiusReason(object),
    };
  }
  return {
    kind: "body",
    object,
    catalogs,
    radius,
    look: { kind: "star", star: portrait.stars[0] },
  };
}

/** A comparison both of whose sides can be drawn, as its page's head describes it. */
export interface DrawnPair {
  /** The bodies' canonical names, in the order drawn. */
  names: [string, string];
  /** The same, the larger first. */
  bySize: [string, string];
  /** Their radii in R☉, in the order drawn, for ordering the pair by size. */
  radii: [number, number];
  /** How the two compare: "Betelgeuse is about 760 times as wide as the Sun." */
  sentence: string;
  /** How many times as wide the larger is, as the sentence gives it; null for the same size. */
  times: string | null;
  /** The words the page gives under the drawing. */
  article: ComparisonArticle | null;
}

/**
 * The pair when both bodies can be drawn, else null: a comparison with a side that can't be
 * drawn is a page of what went wrong, which search engines are kept from. The ratio is the
 * panel's, rounded as it rounds it.
 */
export function drawnPair(comparison: Comparison): DrawnPair | null {
  const [first, second] = comparison.stars.map(outcomeOf);
  if (first.kind !== "body" || second.kind !== "body") return null;
  const names: [string, string] = [first.object.canonical_name, second.object.canonical_name];
  const article = comparisonArticle([
    articleSide(first, comparison.stars[0]),
    articleSide(second, comparison.stars[1]),
  ]);
  const [larger, smaller] =
    first.radius.value >= second.radius.value ? [first, second] : [second, first];
  const bySize: [string, string] = [larger.object.canonical_name, smaller.object.canonical_name];
  const radii: [number, number] = [first.radius.value, second.radius.value];
  const largerName = inProse(bySize[0], true);
  const smallerName = inProse(bySize[1]);
  if (larger.radius.value === smaller.radius.value) {
    return {
      names,
      bySize,
      radii,
      sentence: `${largerName} and ${smallerName} are the same size.`,
      times: null,
      article,
    };
  }
  const value = ratioAbout(larger.radius, smaller.radius);
  return {
    names,
    bySize,
    radii,
    sentence: `${largerName} is about ${value} times as wide as ${smallerName}.`,
    times: value,
    article,
  };
}

/** A side that can be drawn, as its article reads it (article.ts). */
function articleSide(o: Extract<Outcome, { kind: "body" }>, side: Side): ArticleSide {
  const classifications =
    side.classifications && "data" in side.classifications ? side.classifications.data : [];
  return {
    object: o.object,
    catalogs: o.catalogs,
    radius: o.radius,
    classifications,
    body: o.look.kind,
  };
}

function withArticle(text: string) {
  return `${/^[aeiou]/i.test(text) ? "an" : "a"} ${text}`;
}

/** The radius as one string: "694 ± 88 R☉". */
function radiusLine(r: Radius) {
  const { value, uncertainty } = radiusText(r);
  return uncertainty ? `${value} ${uncertainty}` : value;
}

/**
 * Two bodies, stars or planets, side by side at their true relative size, in a Viewport,
 * its inspector holding the zoom bar; below, where each radius comes from. If either
 * query doesn't give a star or a planet with a radius, the panel heads the page with what
 * went wrong.
 */
export function SizesView({
  a,
  b,
  comparison,
  pending,
  examples,
  notable = [],
  image = null,
}: {
  /** The queries compared, the first drawn on the left. */
  a: string;
  b: string;
  comparison: Comparison;
  pending: boolean;
  examples?: PairExample[];
  /** The notable comparisons, for links to those that draw either body. */
  notable?: ComparisonGroup[];
  /** The pair's own picture (lib/share-images.ts), where there is one up to date. */
  image?: ShareImage | null;
}) {
  const { origin, stars: sides } = comparison;
  const outcomes = useMemo(() => sides.map(outcomeOf), [sides]);
  const [zoom, setZoom] = useState(0);
  const [aspect, setAspect] = useState(1.6);
  // A new pair starts with both in view.
  const pairKey = outcomes.map((o) => (o.kind === "body" ? o.object.id : o.query)).join("|");
  const [lastPair, setLastPair] = useState(pairKey);
  if (lastPair !== pairKey) {
    setLastPair(pairKey);
    setZoom(0);
  }

  const calls: ApiCall[] = sides.flatMap((side, i) => {
    const which = i === 0 ? "First object" : "Second object";
    const object: ApiCall = {
      label: which,
      path: `/objects/${pathSegment(side.query)}`,
      body: side.object,
    };
    if (!side.classifications || "error" in side.object) return [object];
    return [
      object,
      {
        label: `${which}'s classifications`,
        path: `/objects/${side.object.data.id}/classifications`,
        body: side.classifications,
      },
    ];
  });

  // Memoized with the loader's data: the drawing restarts only for a new pair.
  const pair = useMemo(() => {
    const [first, second] = outcomes;
    const words = drawnPair(comparison);
    if (first.kind !== "body" || second.kind !== "body" || !words) return null;
    const label = (o: typeof first): ComparedBody => ({
      name: o.object.canonical_name,
      radius: radiusLine(o.radius),
      look: o.look,
    });
    return {
      drawn: [first, second] as const,
      radii: [first.radius.value, second.radius.value] as [number, number],
      compared: [label(first), label(second)] as [ComparedBody, ComparedBody],
      article: words.article,
      sentence: words.sentence,
    };
  }, [outcomes, comparison]);

  const search = <SizesSearch key={`${a}|${b}`} a={a} b={b} pending={pending} />;

  if (!pair) {
    return (
      <PanelPage pending={pending} panel={<InlinePanel a={a} b={b} pending={pending} />}>
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
          {outcomes.map((o, i) =>
            o.kind === "problem" ? <Problem key={i} problem={o} side={i} a={a} b={b} /> : null,
          )}
          <ExampleLinks examples={EXAMPLES_ON_PROBLEM} className="justify-center" />
        </div>
      </PanelPage>
    );
  }

  const { drawn, radii, compared, article, sentence } = pair;
  const [larger, smaller] =
    drawn[0].radius.value >= drawn[1].radius.value ? [drawn[0], drawn[1]] : [drawn[1], drawn[0]];
  const ratio = ratioText(larger.radius, smaller.radius);
  const ratioLine = ratio.uncertainty ? `${ratio.value} ± ${ratio.uncertainty}` : ratio.value;
  const largerName = larger.object.canonical_name;
  const smallerName = smaller.object.canonical_name;
  const same = larger.radius.value === smaller.radius.value;

  const header: PanelHeader = {
    eyebrow: "Star size comparison",
    title: `${drawn[0].object.canonical_name} vs ${drawn[1].object.canonical_name}`,
    detail: same ? "same size" : `${ratio.value}×`,
    facts: [
      ...drawn.map((star) => {
        const { value, uncertainty } = radiusText(star.radius);
        return {
          label: star.object.canonical_name,
          value,
          extra: uncertainty,
          source: radiusSource(star.radius, star.catalogs),
        };
      }),
      {
        label: "Size ratio",
        value: same ? "1×" : `${ratio.value}×`,
        extra: ratio.uncertainty && `± ${ratio.uncertainty}`,
        source: same
          ? "Both radii are the same"
          : `${inProse(largerName, true)}'s radius is ${ratioLine} times ${inProse(smallerName)}'s, ${ROUNDED[ratio.rounding]}.`,
      },
    ],
    origin,
    calls,
  };

  const zoomable = canZoom(radii, aspect);
  const shown = magnification(radii, aspect, zoom);

  return (
    <AppPage>
      <Viewport
        pending={pending}
        panel={
          <ViewportPanel
            search={search}
            pending={pending}
            header={header}
            examples={examples?.map(exampleLink)}
            help={sizesHelp}
          >
            <ZoomBar
              zoom={zoom}
              onZoom={setZoom}
              onStep={(factor) => setZoom(zoomBy(radii, aspect, zoom, factor))}
              zoomable={zoomable}
              magnification={shown}
              smallerName={smallerName}
            />
          </ViewportPanel>
        }
      >
        <SizeCanvas
          key={pairKey}
          stars={compared}
          radii={radii}
          seed={seedOf(pairKey)}
          zoom={zoom}
          onZoom={setZoom}
          onAspect={setAspect}
        />
      </Viewport>
      <PageBody>
        {article && (
          <ArticleView
            article={article}
            objects={[drawn[0].object, drawn[1].object]}
            sentence={sentence}
            image={image}
          />
        )}
        <section className="flex flex-col gap-3">
          <PanelHeading>Where these sizes come from</PanelHeading>
          <div className="grid gap-4 md:grid-cols-2">
            {drawn.map((star) => (
              <SourceCard key={star.object.id} star={star} />
            ))}
          </div>
        </section>
        <RelatedComparisons
          pages={relatedComparisons(notable, larger.object.id, smaller.object.id)}
        />
      </PageBody>
    </AppPage>
  );
}

/**
 * Links to other comparisons that draw either body, by their own addresses, and to every
 * comparison. Nothing when none is known (the API couldn't list them).
 */
function RelatedComparisons({ pages }: { pages: ComparisonPage[] }) {
  if (pages.length === 0) return null;
  return (
    <section className="flex flex-col gap-3">
      <PanelHeading>More size comparisons</PanelHeading>
      <ul className="flex flex-wrap gap-2">
        {pages.map((page) => (
          <li key={page.path}>
            <Link
              to="/compare/$pair"
              params={{ pair: pairOfPath(page.path) }}
              className="inline-flex h-8 items-center rounded-full border border-border bg-background/40 px-3.5 text-sm text-foreground/85 transition-colors hover:border-nebula/60 hover:text-foreground"
            >
              {page.objects[0].name} vs {page.objects[1].name}
            </Link>
          </li>
        ))}
      </ul>
      <Link
        to="/compare"
        className="inline-flex items-center gap-1 self-start text-sm font-medium text-nebula-soft underline-offset-3 hover:underline"
      >
        Every size comparison
        <ArrowRightIcon className="size-3.5" />
      </Link>
    </section>
  );
}

/** The panel on its own, at the top of a page with nothing to draw. */
export function InlinePanel({ a, b, pending }: { a: string; b: string; pending: boolean }) {
  return (
    <ViewportPanel
      inline
      search={<SizesSearch key={`${a}|${b}`} a={a} b={b} pending={pending} />}
      pending={pending}
      header={null}
    />
  );
}

/** A pair as an example in the panel's menu. */
function exampleLink(e: PairExample): ExampleLink {
  return {
    label: `${e.a} vs ${e.b}`,
    shows: e.shows,
    to: "/apps/sizes",
    search: { a: e.a, b: e.b },
  };
}

/** How the size ratio was rounded, ending its tooltip. */
const ROUNDED: Record<RatioRounding, string> = {
  uncertainty: "rounded to the two radii's combined uncertainty",
  digits: "to three significant digits, as a radius has no published uncertainty",
  sun: "to four significant digits: the Sun's radius is the IAU's nominal 695,700 km, a unit rounded from measurements",
};

/** Where a radius the panel shows comes from, for its tooltip. */
function radiusSource(r: Radius, catalogs: CatalogInfo[]) {
  switch (r.kind) {
    case "sun":
      return "The unit: the IAU's nominal solar radius (2015 Resolution B3)";
    case "derived":
      return DERIVED_SOURCE[radiusEvidence(r.derived)](
        r.derived.method.endsWith("_distance") ? "a published distance" : "its parallax",
      );
    case "published": {
      const { catalog, release } = r.measurement.source;
      return `${catalogShortName(catalog, catalogs)}${release ? ` ${release}` : ""}, as published`;
    }
    case "model":
      return `A model estimate, not a measurement: ${modelPipeline(r.measurement)}'s radius from ${catalogShortName(r.measurement.source.catalog, catalogs)}, fitted with stellar models. No measured or estimated angular diameter is known. Printed as published, with the fit's 16th and 84th percentiles.`;
  }
}

/** Where a derived radius comes from, for its tooltip, given where its distance comes from. */
const DERIVED_SOURCE = {
  measured: (distance: string) =>
    `Computed by Arcosmos from its measured angular diameter and ${distance}, and rounded to its uncertainty. The card below shows both.`,
  estimated: (distance: string) =>
    `An estimate: computed by Arcosmos from the angular diameter JSDC estimates from its brightness and spectral type, and ${distance}, rounded to its uncertainty. No measured diameter is known. The card below shows both inputs.`,
  inferred: () =>
    "Inferred, not measured: computed by Arcosmos with the Stefan–Boltzmann law from the luminosity and temperature a publication gives. No one has measured its angular size, and published values for such stars differ widely. The card below shows both inputs.",
};

/** Pairs offered when a query didn't give a star or a planet with a radius. */
const EXAMPLES_ON_PROBLEM: PairExample[] = [
  { a: "Sun", b: "Betelgeuse", shows: "A red supergiant" },
  { a: "Proxima Centauri", b: "Sun", shows: "A red dwarf" },
  { a: "Sirius", b: "Sun", shows: "The brightest star in the night sky" },
  { a: "Earth", b: "Sun", shows: "A planet and its star" },
  { a: "TRAPPIST-1 e", b: "Earth", shows: "An Earth-sized planet of another star" },
];

function ExampleLinks({ examples, className }: { examples: PairExample[]; className?: string }) {
  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className ?? ""}`}>
      <span className="text-xs text-muted-foreground">Try</span>
      {examples.map((e) => (
        <Link
          key={`${e.a}|${e.b}`}
          to="/apps/sizes"
          search={{ a: e.a, b: e.b }}
          title={e.shows}
          className="inline-flex h-6 items-center rounded-full border border-border bg-background/40 px-2.5 text-xs text-foreground/80 transition-colors hover:border-nebula/60 hover:text-foreground"
        >
          {e.a} vs {e.b}
        </Link>
      ))}
    </div>
  );
}

/**
 * The two bodies to compare. A plain GET form, so it works before the page hydrates; after
 * that the router navigates. Swapping puts each on the other side at once.
 */
function SizesSearch({ a, b, pending }: { a: string; b: string; pending: boolean }) {
  const navigate = useNavigate();
  const [first, setFirst] = useState(a);
  const [second, setSecond] = useState(b);

  function go(x: string, y: string) {
    if (x.trim() && y.trim()) {
      void navigate({ to: "/apps/sizes", search: { a: x.trim(), b: y.trim() } });
    }
  }

  const field = "w-full min-w-0 text-sm";
  return (
    <form
      role="search"
      action="/apps/sizes"
      method="get"
      onSubmit={(event) => {
        event.preventDefault();
        go(first, second);
      }}
    >
      {/* One bar, like the other apps' search: one body, the swap, the other, the submit. */}
      <InputGroup className="h-9 rounded-lg bg-card/70 pr-1 dark:bg-card/70">
        <NameCompletionBox
          app="sizes"
          value={first}
          onValueChange={setFirst}
          onPick={(completion) => {
            setFirst(completion.query);
            go(completion.query, second);
          }}
        >
          {(completion) => (
            <InputGroupInput
              {...completion}
              name="a"
              placeholder="Star or planet"
              aria-label="First star or planet, drawn on the left"
              autoComplete="off"
              spellCheck={false}
              maxLength={200}
              required
              className={`${field} pl-3`}
            />
          )}
        </NameCompletionBox>
        <InputGroupButton
          size="icon-xs"
          aria-label="Swap the two"
          title="Swap"
          onClick={() => {
            setFirst(second);
            setSecond(first);
            go(second, first);
          }}
          className="shrink-0 text-muted-foreground"
        >
          <ArrowLeftRightIcon />
        </InputGroupButton>
        <NameCompletionBox
          app="sizes"
          value={second}
          onValueChange={setSecond}
          onPick={(completion) => {
            setSecond(completion.query);
            go(first, completion.query);
          }}
        >
          {(completion) => (
            <InputGroupInput
              {...completion}
              name="b"
              placeholder="Star or planet"
              aria-label="Second star or planet, drawn on the right"
              autoComplete="off"
              spellCheck={false}
              maxLength={200}
              required
              className={field}
            />
          )}
        </NameCompletionBox>
        <InputGroupAddon align="inline-end">
          <SubmitButton pending={pending} label="Compare" />
        </InputGroupAddon>
      </InputGroup>
    </form>
  );
}

/** The size comparison's keys and gestures, for the inspector's ? popover. */
function sizesHelp(): HelpItem[] {
  return [
    { keys: "Scroll", does: "Zoom" },
    { keys: "Pinch", does: "Zoom, on a touch screen" },
    { keys: "+ −", does: "Zoom in and out, with the drawing focused" },
    { keys: "0", does: "Show both" },
  ];
}

/** How much one press of a zoom button scales the view. */
const BUTTON_STEP = 2;

/** The zoom, from both in view to the smaller up close, and what's to scale. */
function ZoomBar({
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
          follow its spectral type or temperature, as in the object lookup; its surface pattern, rim
          and glow are illustrative, not to scale. No one has seen what a planet beyond the Solar
          System looks like: each is drawn as rock, a Neptune-like world or a gas giant by its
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
 * Where a body's radius comes from: the lookup's radius block, or for the Sun, the unit. A
 * planet's says what it's drawn as, and why.
 */
function SourceCard({ star }: { star: Extract<Outcome, { kind: "body" }> }) {
  const { object, catalogs, radius, look } = star;
  return (
    <Card className="gap-4 px-5 py-5">
      <div className="flex items-center justify-between gap-3">
        <ObjectLink object={object} className="text-base" />
        <TypeBadge type={object.object_type} />
      </div>
      {radius.kind === "sun" ? (
        <div className="flex flex-col gap-2">
          <span className="text-xs text-muted-foreground">Radius</span>
          <span className="font-mono text-lg">1 R☉</span>
          <p className="text-xs text-muted-foreground">
            The unit stars' radii are given in: the IAU's nominal solar radius,{" "}
            {SOLAR_RADIUS_KM.toLocaleString("en-US")} km (IAU 2015 Resolution B3).
          </p>
        </div>
      ) : (
        <RadiusBlock object={object} catalogs={catalogs} />
      )}
      {look.kind === "planet" && look.planet.solar && <SolarFace planet={look.planet} />}
      {look.kind === "planet" && !look.planet.solar && (
        <p className="text-xs text-muted-foreground">
          Drawn as {WORLD_LABEL[look.planet.world]}, from its radius alone: planets smaller than
          about 1.6 R⊕ are mostly rock, and from about 6 R⊕ mostly gas. Its colors and surface are
          made up. One Earth radius is {EARTH_RADIUS_KM.toLocaleString("en-US")} km, the IAU's
          equatorial value, which the NASA Exoplanet Archive uses.
        </p>
      )}
    </Card>
  );
}

/** What the drawing of one of the Sun's planets shows, and whose map it is. */
function SolarFace({ planet }: { planet: PlanetSpec }) {
  const shape = "Drawn at its equatorial radius across and its polar radius from pole to pole";
  const { map } = planet;
  return (
    <p className="text-xs text-muted-foreground">
      {map ? (
        <>
          {shape}, in NASA's global map of it: {map.title}. Credit:{" "}
          <a
            href={map.page}
            target="_blank"
            rel="noreferrer"
            className="text-nebula-soft underline-offset-3 hover:underline"
          >
            {map.credit}
          </a>
          . Until the map loads, a stand-in in its colors.
        </>
      ) : planet.face === "featureless" ? (
        `${shape}, as the nearly featureless face it shows in visible light, in colors near its own. Its faint markings are a stand-in.`
      ) : (
        `${shape}, in colors near its own. No NASA global map of it exists in visible light, so its bands and clouds are a stand-in.`
      )}
    </p>
  );
}

/** A query that gave nothing to draw, and what to do about it. */
function Problem({
  problem,
  side,
  a,
  b,
}: {
  problem: Extract<Outcome, { kind: "problem" }>;
  side: number;
  a: string;
  b: string;
}) {
  return (
    <Alert>
      <CircleAlertIcon />
      <AlertTitle>{problem.title}</AlertTitle>
      <AlertDescription>
        {problem.text && <p>{problem.text}</p>}
        {problem.suggestions && problem.suggestions.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span>Did you mean</span>
            {problem.suggestions.map((c) => (
              <Link
                key={c.id}
                to="/apps/sizes"
                search={side === 0 ? { a: c.id, b } : { a, b: c.id }}
                className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border bg-background/40 px-3 text-[13px] text-foreground/85 hover:border-nebula/60 hover:text-foreground"
              >
                {c.canonical_name}
                {c.name !== c.canonical_name && (
                  <span className="text-[11px] text-muted-foreground">as {c.name}</span>
                )}
              </Link>
            ))}
          </div>
        )}
        {problem.candidates && (
          <ul className="flex flex-wrap gap-1.5 pt-1">
            {problem.candidates.map((c) => (
              <li key={c.id}>
                <Link
                  to="/apps/sizes"
                  search={side === 0 ? { a: c.id, b } : { a, b: c.id }}
                  className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border bg-background/40 px-3 text-[13px] text-foreground/85 hover:border-nebula/60 hover:text-foreground"
                >
                  {c.canonical_name}
                  <span className="text-[11px] text-muted-foreground">
                    {objectTypeLabel(c.object_type)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {!problem.candidates && (
          <Link
            to="/apps/lookup"
            search={{ q: problem.query }}
            className="font-medium text-nebula-soft underline-offset-3 hover:underline"
          >
            Open “{problem.query}” in the object lookup
          </Link>
        )}
      </AlertDescription>
    </Alert>
  );
}
