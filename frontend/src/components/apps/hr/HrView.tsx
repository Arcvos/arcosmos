import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { cn } from "cn";
import {
  ArrowRightIcon,
  CircleAlertIcon,
  LoaderCircleIcon,
  SquareDashedMousePointerIcon,
} from "lucide-react";
import { pathSegment, type ApiCall } from "#/components/apps/ApiCallsSheet";
import { labelOfRow } from "#/components/apps/neighborhood/allStars";
import { centerKey } from "#/components/apps/neighborhood/stars";
import { CatalogCard, PanelHeading } from "#/components/apps/parts";
import { SURFACE } from "#/components/apps/viewport/overlay";
import { AppPage, PageBody, Stage, Viewport } from "#/components/apps/viewport/Viewport";
import {
  ViewportPanel,
  type ExampleLink,
  type HelpItem,
  type Notice,
  type PanelHeader,
} from "#/components/apps/viewport/ViewportPanel";
import { stepAt } from "#/components/labs/engine";
import { LabStep, type LabTool, type PageLink } from "#/components/labs/LabStep";
import type { ReportSource } from "#/components/labs/report";
import { useAnswers } from "#/components/labs/useAnswers";
import { Button } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import { LAB_IDS } from "#/lib/lab-ids";
import type { viewDiagram } from "#/server/hr";
import { BRIGHT_QUERY, LOCATE_QUERY } from "#/server/hr";
import { BRUSH_TOOL, countWithin, tally, type HrActivity, type Situation } from "./lab";
import { brightOfObject, placeBrightest, shownBrightest, type Brightest } from "./bright";
import { Controls } from "./Controls";
import { HrCanvas, type Pick } from "./HrCanvas";
import { census as countStars, indexOfRow, rowOfKey, visibility, type Plotted } from "./plot";
import { SUN } from "./scales";
import { filtersOf, gaiaIdOf, selectionOf, selectionParam, type HrSearch } from "./search";
import {
  BrightDetails,
  PickSummary,
  SelectionSummary,
  StarDetails,
  SunDetails,
  type Picked,
} from "./StarCards";
import { useRecord, useStars } from "./useStars";

export type DiagramResult = Awaited<ReturnType<typeof viewDiagram>>;
type Located = NonNullable<DiagramResult["located"]>;

/** How long after the last change of a control the URL takes it up, milliseconds. */
const URL_DELAY = 250;

/** The diagram's keys and gestures, for the panel's help. */
function diagramHelp(): HelpItem[] {
  return [
    { keys: "Drag", does: "Pan" },
    { keys: "Scroll", does: "Zoom (or pinch, or double-click)" },
    { keys: "+ −", does: "Zoom in and out" },
    { keys: "0", does: "Show the whole diagram" },
    { keys: "Click", does: "Pick a star" },
    { keys: "Shift + drag, B", does: "Select a box of stars" },
    { keys: "Esc", does: "Clear the box being drawn, then the selection, then the pick" },
  ];
}

function megabytes(bytes: number) {
  return `${(bytes / 1e6).toFixed(1)} MB`;
}

/** What a searched star comes to on the diagram: a pick, a note about it, or why there's none. */
function findLocated(
  located: Located,
  plotted: Plotted,
  brightest: Brightest | null,
): { pick: Pick | null; notice?: Notice } {
  const { q, body, object } = located;
  if ("error" in body) {
    // Beyond the nearby-stars table, it may still be one of the brightest stars.
    const known =
      object && "data" in object && brightest ? brightOfObject(brightest, object.data.id) : null;
    if (known) {
      return {
        pick:
          known.plotted >= 0
            ? { kind: "star", index: known.plotted }
            : { kind: "bright", hip: known.hip },
      };
    }
    // Most Gaia sources have no object for the API to resolve, but a nearby one is a row of
    // the table all the same: GCNS keys its rows by Gaia source id.
    const gaiaId = gaiaIdOf(q);
    const row = gaiaId ? rowOfKey(plotted.all, `gcns:${gaiaId}`) : -1;
    if (row >= 0) {
      const index = indexOfRow(plotted, row);
      return index >= 0
        ? { pick: { kind: "star", index } }
        : {
            pick: null,
            notice: {
              tone: "info",
              text: `${q} has no G magnitude or no color in the nearby-stars catalogs, so the diagram can't place it.`,
            },
          };
    }
    return { pick: null, notice: { tone: "error", text: `“${q}”: ${body.error.message}` } };
  }
  const { center, target } = body.metadata;
  const name = center.object.canonical_name;
  const host: Notice | undefined =
    target.id !== center.object.id
      ? {
          tone: "info",
          text: `${target.canonical_name} is a planet, so the star it orbits, ${name}, is picked.`,
        }
      : undefined;
  // The Sun has no position: it's the origin, and the diagram marks it by reference values.
  if (center.position === null) return { pick: { kind: "sun" }, notice: host };
  const row = rowOfKey(plotted.all, centerKey(center));
  const index = row < 0 ? -1 : indexOfRow(plotted, row);
  if (index < 0) {
    return {
      pick: null,
      notice: {
        tone: "info",
        text: `${name} has no G magnitude or no color in the nearby-stars catalogs, so the diagram can't place it.`,
      },
    };
  }
  return { pick: { kind: "star", index }, notice: host };
}

/**
 * An activity of a lab, run on the diagram: the page hands it over (routes/labs/), and the
 * diagram's panel shows its step in place of the filters. The diagram knows no activity of
 * its own.
 */
export interface HrLab {
  /** The lab's id, which with the activity's names the saved answers. */
  id: string;
  activity: HrActivity;
  /** The step shown, from 0; one past the last is the report. */
  index: number;
  /** The page of the step at an index, with that step's whole diagram. */
  link: (index: number) => PageLink;
  /** Where leaving the activity goes. */
  exit: PageLink;
  source: ReportSource;
}

/**
 * The H-R diagram of every star in the nearby-stars catalogs, in a Viewport: its inspector
 * holds the filters (or a lab's step) and what's picked and selected; below, the picked
 * star's values, how to read the diagram, and the catalogs.
 */
export function HrView({
  search,
  onSearch,
  result,
  pending,
  examples,
  lab,
}: {
  /** The diagram's state, from the URL. */
  search: HrSearch;
  /** Puts changed values in the URL; `undefined` removes one. */
  onSearch: (patch: Partial<HrSearch>) => void;
  result: DiagramResult;
  pending: boolean;
  examples: ExampleLink[];
  /** An activity to run on the diagram, on a lab's page. */
  lab?: HrLab;
}) {
  const stars = useStars();
  const { plotted } = stars;

  // A control answers at once, from `draft`; the URL follows a moment after the last change.
  const [draft, setDraft] = useState<Partial<HrSearch>>({});
  const waiting = useRef<{ timer: number; patch: Partial<HrSearch> } | null>(null);
  const commit = useRef(onSearch);
  commit.current = onSearch;
  const change = (patch: Partial<HrSearch>) => {
    setDraft((d) => ({ ...d, ...patch }));
    const merged = { ...waiting.current?.patch, ...patch };
    window.clearTimeout(waiting.current?.timer);
    waiting.current = {
      patch: merged,
      timer: window.setTimeout(() => {
        waiting.current = null;
        commit.current(merged);
      }, URL_DELAY),
    };
  };
  // Once the URL has changed, by a control or by a link, it's the state again.
  const searchKey = JSON.stringify(search);
  useEffect(() => {
    if (!waiting.current) setDraft({});
  }, [searchKey]);
  useEffect(() => () => window.clearTimeout(waiting.current?.timer), []);

  // An activity's step, or its report one past the last. A step's link carries the whole
  // diagram, so a control changed a moment before must not follow into the next step.
  const activity = lab?.activity ?? null;
  const { index: stepIndex, step } = activity
    ? stepAt(activity, lab?.index ?? 0)
    : { index: 0, step: null };
  const stepKey = activity ? `${activity.id}:${stepIndex}` : "";
  useEffect(() => {
    window.clearTimeout(waiting.current?.timer);
    waiting.current = null;
    setDraft({});
  }, [stepKey]);
  const answers = useAnswers(lab ? `${lab.id}/${lab.activity.id}` : null);
  const state: HrSearch = { ...search, ...draft };

  const { d, poe, eye, sel } = state;
  const filters = useMemo(() => filtersOf({ d, poe, eye }), [d, poe, eye]);
  const selection = useMemo(() => selectionOf(sel), [sel]);
  const mask = useMemo(() => (plotted ? visibility(plotted, filters) : null), [plotted, filters]);
  const census = useMemo(
    () => (plotted && mask ? countStars(plotted, mask, selection) : null),
    [plotted, mask, selection],
  );

  // The brightest stars: placed once the nearby stars are in, since some are among them.
  const brightBody = "error" in result.bright ? null : result.bright;
  const brightError = "error" in result.bright ? result.bright.error.message : null;
  const brightest = useMemo(
    () => (brightBody && plotted ? placeBrightest(brightBody, plotted) : null),
    [brightBody, plotted],
  );
  const brightOn = state.bright !== false;
  const shownBright = useMemo(
    () => (brightest && mask && brightOn ? shownBrightest(brightest, filters, mask) : null),
    [brightest, mask, brightOn, filters],
  );

  const [pick, setPick] = useState<Pick | null>(null);
  const [brushing, setBrushing] = useState(false);

  // A searched star is picked once the stars are in, and again for each new search.
  const { located } = result;
  const found = useMemo(
    () => (located && plotted ? findLocated(located, plotted, brightest) : null),
    [located, plotted, brightest],
  );
  // A new step starts with nothing picked or half selected, but for the star it searches.
  const [lastStep, setLastStep] = useState(stepKey);
  if (stepKey !== lastStep) {
    setLastStep(stepKey);
    setPick(search.q && found ? found.pick : null);
    setBrushing(false);
  }
  const [lastFound, setLastFound] = useState<typeof found>(null);
  if (found !== lastFound) {
    setLastFound(found);
    if (found) setPick(found.pick);
  }

  const { record, call: recordCall } = useRecord(
    plotted,
    pick?.kind === "star" ? pick.index : null,
  );
  const pickedBright =
    pick?.kind === "bright" ? (brightest?.stars.find((s) => s.hip === pick.hip) ?? null) : null;
  const picked: Picked | null = !pick
    ? null
    : pick.kind === "sun"
      ? { kind: "sun" }
      : pick.kind === "bright"
        ? pickedBright && { kind: "bright", luminary: pickedBright }
        : plotted
          ? {
              kind: "star",
              label: labelOfRow(plotted.all, plotted.rows[pick.index]),
              converted: plotted.converted[pick.index] === 1,
              record,
            }
          : null;

  // What an activity's answers are checked against: the counts, the selection and the pick.
  const selected = useMemo(
    () => (plotted && mask && selection ? tally(plotted, mask, selection) : null),
    [plotted, mask, selection],
  );
  const situation = useMemo<Situation | null>(() => {
    if (!plotted || !census) return null;
    const place =
      pick?.kind === "sun"
        ? { label: "The Sun", bpRp: SUN.bpRp, absoluteG: SUN.absoluteG, distancePc: null }
        : pick?.kind === "star"
          ? {
              label: labelOfRow(plotted.all, plotted.rows[pick.index]),
              bpRp: plotted.bpRp[pick.index],
              absoluteG: plotted.absoluteG[pick.index],
              distancePc: plotted.distance[pick.index],
            }
          : pickedBright
            ? {
                label: pickedBright.label,
                bpRp: pickedBright.bpRp,
                absoluteG: pickedBright.absoluteG,
                distancePc: pickedBright.distancePc,
              }
            : null;
    return { census, selected, pick: place, within: (pc) => countWithin(plotted, pc) };
  }, [plotted, census, selected, pick, pickedBright]);

  /** The diagram's tools a task can offer beside its question. */
  const tools: Record<string, LabTool> = {
    [BRUSH_TOOL]: {
      label: "Draw a box",
      activeLabel: "Drag across the diagram…",
      icon: SquareDashedMousePointerIcon,
      active: brushing,
      onToggle: setBrushing,
    },
  };

  const calls: ApiCall[] = [
    {
      label: "Every star",
      path: "/stars/all",
      body: null,
      binary: {
        summary: plotted
          ? `An Apache Arrow stream of ${plotted.all.count.toLocaleString("en-US")} stars, ${megabytes(plotted.all.bytes)}: every row of the nearby-stars table, with its catalog and record, position, color, absolute magnitude, parallax over error, planet count and designations. The diagram plots the ${plotted.count.toLocaleString("en-US")} with an absolute G and a color. pyarrow, polars and DuckDB read it directly.`
          : "An Apache Arrow stream of every star in the nearby-stars table, still loading.",
        file: "stars.arrow",
      },
    },
    {
      label: "Brightest stars",
      path: `/stars/bright?${new URLSearchParams(BRIGHT_QUERY).toString().replaceAll("+", "%20")}`,
      body: result.bright,
    },
    ...(located
      ? [
          {
            label: "Searched star",
            path: `/objects/${pathSegment(located.q)}/nearby?${new URLSearchParams(LOCATE_QUERY).toString().replaceAll("+", "%20")}`,
            body: located.body,
          },
          ...(located.object
            ? [
                {
                  label: "Searched object",
                  path: `/objects/${pathSegment(located.q)}`,
                  body: located.object,
                },
              ]
            : []),
        ]
      : []),
    ...(recordCall ? [recordCall] : []),
  ];

  // While the stars load, the diagram itself says so (StarsLoading), not the panel.
  const notices: Notice[] = [];
  if (stars.error) {
    notices.push({ tone: "error", text: `The stars didn't load: ${stars.error}` });
  } else if (plotted) {
    notices.push({
      tone: "info",
      text: `${plotted.unplotted.toLocaleString("en-US")} of the catalogs' ${plotted.all.count.toLocaleString("en-US")} rows have no G magnitude or no color, and aren't plotted. ${plotted.convertedCount} bright stars Gaia has no G for are placed by CNS5's values from Hipparcos.`,
    });
  }
  if (brightError) {
    notices.push({ tone: "info", text: `The brightest stars didn't load: ${brightError}` });
  } else if (brightest && brightOn) {
    notices.push({
      tone: "info",
      text: `✦ ${brightest.marked} of the sky's ${brightest.stars.length + brightest.unplaced} brightest stars (Hipparcos, Hp ≤ 3) aren't in those catalogs: they lie beyond them, or are too bright for Gaia. Each is marked from its Hipparcos magnitude and color converted to Gaia's, with bars a sigma long, and isn't counted with the nearby stars.`,
    });
  }
  if (found?.notice) notices.push(found.notice);
  // A step's own text is what to read: the standing notes would crowd it out.
  const shownNotices = activity
    ? notices.filter((n) => n.tone === "error" || n === found?.notice || !plotted)
    : notices;

  const count = (n: number) => n.toLocaleString("en-US");
  const share = (n: number, of: number) => (of > 0 ? `${((100 * n) / of).toFixed(1)}%` : "—");
  const header: PanelHeader = {
    eyebrow: activity
      ? step
        ? `${activity.title} · step ${stepIndex + 1} of ${activity.steps.length}`
        : activity.title
      : "Hertzsprung–Russell (HR) diagram",
    title: activity
      ? (step?.title ?? "Your report")
      : `${eye ? "Naked-eye stars" : "Stars"} ${d ? `within ${d} pc` : "near the Sun"}`,
    detail: activity
      ? step
        ? `step ${stepIndex + 1} of ${activity.steps.length}`
        : "report"
      : census
        ? `${count(census.shown)} stars`
        : undefined,
    facts:
      // In an activity, only a step that reads the counts shows them.
      census && (!activity || step?.facts)
        ? [
            {
              label: "Stars plotted",
              value: count(census.shown),
              source:
                "Rows of the nearby-stars catalogs (CNS5 and GCNS) with an absolute G and a color, after the filters. Counted by this page.",
            },
            {
              label: "Fainter than the Sun",
              value: share(census.fainterThanSun, census.shown),
              source:
                "The share of the plotted stars whose absolute G is fainter than the Sun's, 4.67 (Casagrande & VandenBerg 2018). Counted by this page.",
            },
            {
              label: "White dwarfs",
              value: count(census.whiteDwarfs),
              source:
                "Plotted stars bluer than BP − RP 2 and below the line M_G = 10 + 2.6 (BP − RP). A rough count by this page from where the stars lie, not a classification.",
            },
            {
              label: "Giants",
              value: count(census.giants),
              source:
                "Plotted stars redder than BP − RP 0.9 and above the line M_G = 1.6 + 2.2 (BP − RP). A rough count by this page from where the stars lie, not a classification.",
            },
          ]
        : undefined,
    origin: result.origin,
    calls,
  };

  const reach = plotted ? Math.min(d ?? Infinity, plotted.reach) : 100;
  const doneStar = record?.status === "done" ? record.star : null;

  return (
    <AppPage>
      <Viewport
        pending={pending}
        panel={
          <ViewportPanel
            to="/apps/hr"
            q={search.q}
            keep={{
              d: search.d === undefined ? undefined : String(search.d),
              poe: search.poe === undefined ? undefined : String(search.poe),
              eye: search.eye,
              regions: search.regions === false ? "false" : undefined,
              radii: search.radii,
              bright: search.bright === false ? "false" : undefined,
              sel: search.sel,
            }}
            // On a lab's page a search picks the star in place: the page isn't this app's.
            onSearch={lab ? (q) => onSearch({ q }) : undefined}
            pending={pending}
            placeholder="Star name or Gaia/HIP ID"
            searchLabel="Star to find on the diagram"
            submitLabel="Find it"
            header={header}
            notices={shownNotices}
            exampleLinks={examples}
            help={diagramHelp}
          >
            {lab && activity ? (
              <>
                <LabStep
                  activity={activity}
                  index={stepIndex}
                  situation={situation}
                  answers={answers}
                  tools={tools}
                  link={lab.link}
                  exit={lab.exit}
                  source={lab.source}
                />
                {step?.controls && <Controls search={state} onChange={change} />}
              </>
            ) : (
              <Controls search={state} onChange={change} />
            )}
          </ViewportPanel>
        }
        bottom={(fullscreen) =>
          (picked || (selection && plotted && mask && census)) && (
            <div className="flex flex-col gap-4">
              {selection && plotted && mask && census && (
                <SelectionSummary
                  plotted={plotted}
                  mask={mask}
                  selection={selection}
                  census={census}
                  reach={reach}
                  onClose={() => change({ sel: undefined })}
                />
              )}
              {picked && (
                <PickSummary
                  picked={picked}
                  fullscreen={fullscreen}
                  onClose={() => setPick(null)}
                />
              )}
            </div>
          )
        }
      >
        <HrCanvas
          plotted={plotted}
          mask={mask}
          shown={census?.shown ?? 0}
          selection={selection}
          pick={pick}
          bright={shownBright}
          regions={state.regions !== false}
          radii={Boolean(state.radii)}
          brushing={brushing}
          onPick={setPick}
          onSelect={(box) => change({ sel: box ? selectionParam(box) : undefined })}
          onBrushing={setBrushing}
        />
        {!plotted && <StarsLoading received={stars.received} error={stars.error} />}
      </Viewport>

      <PageBody>
        {pick?.kind === "sun" && (
          <Card id="star-details" className="scroll-mt-(--header-height) px-5 py-5">
            <SunDetails onClose={() => setPick(null)} />
          </Card>
        )}
        {pickedBright && brightBody && (
          <Card id="star-details" className="scroll-mt-(--header-height) px-5 py-5">
            <BrightDetails
              luminary={pickedBright}
              catalogs={brightBody.metadata.catalogs}
              onClose={() => setPick(null)}
            />
          </Card>
        )}
        {pick?.kind === "star" && doneStar && plotted && (
          <Card id="star-details" className="scroll-mt-(--header-height) px-5 py-5">
            <StarDetails
              star={doneStar}
              converted={plotted.converted[pick.index] === 1}
              catalogs={plotted.all.catalogs}
              onClose={() => setPick(null)}
            />
          </Card>
        )}

        {/* The H–R diagram lab, whose id is "hr", where this copy of the site has it. */}
        {!lab && LAB_IDS.includes("hr") && (
          <Card className="flex-row flex-wrap items-center justify-between gap-4 px-5 py-5">
            <div className="flex max-w-2xl flex-col gap-1">
              <h3 className="text-sm font-medium">Teaching with the diagram?</h3>
              <p className="text-sm leading-relaxed text-muted-foreground">
                The H–R diagram lab has activities students work through on this diagram, a step at
                a time, with checked answers, a report to hand in and an instructor's key.
              </p>
            </div>
            <Button asChild variant="outline" size="sm">
              <Link to="/labs/$lab" params={{ lab: "hr" }}>
                The lab
                <ArrowRightIcon data-icon="inline-end" />
              </Link>
            </Button>
          </Card>
        )}

        <section className="flex flex-col gap-3">
          <PanelHeading>Reading the diagram</PanelHeading>
          <div className="grid gap-4 md:grid-cols-2">
            <Reading title="The two axes">
              Across is color: Gaia's BP − RP, the star's brightness in blue light against red. Hot,
              blue stars are on the left and cool, red ones on the right. Down is absolute G
              magnitude, how bright the star would look from 10 parsecs away. Smaller numbers are
              more luminous, and five magnitudes is a factor of 100. The API derives it from the
              star's G magnitude and parallax, with no correction for dust.
            </Reading>
            <Reading title="The top and right scales">
              The spectral class and temperature along the top are those of a main-sequence star of
              each color (Pecaut &amp; Mamajek 2013). A giant or a white dwarf of the same color
              differs somewhat. The right-hand scale is luminosity in the G band against the Sun's.
              It isn't total luminosity: a red dwarf gives most of its light in the infrared,
              outside the band.
            </Reading>
            <Reading title="The groups">
              Most stars lie along the main sequence, where a star spends most of its life fusing
              hydrogen: the more massive, the hotter and more luminous. Giants, above it, are stars
              that have swollen late in life. White dwarfs, below it, are the Earth-sized cores such
              stars leave behind. The lines of constant radius show why: at one color, a star 100
              times smaller is 10 magnitudes fainter. They treat each star as a blackbody, so
              they're good to a few tenths of a magnitude.
            </Reading>
            <Reading title="The brightest stars (✦)">
              The catalogs reach a little over 100 parsecs, and no supergiant lies that near: stars
              so luminous are rare. So the diagram also marks the brightest stars in the sky, from
              Hipparcos, which measured the ones too bright for Gaia. Betelgeuse, Rigel, Antares and
              Deneb sit along the top, tens of thousands of times more luminous than the Sun. They
              are chosen for being bright, not for being near, so they aren't counted with the
              nearby stars. The stars we see at night are the luminous few, not the faint majority.
              Their places are estimates: Hipparcos magnitudes converted to Gaia's bands, with no
              correction for dust, at the distances their own pages give, known to 10 or 20 percent.
            </Reading>
          </div>
        </section>

        {plotted && plotted.all.catalogs.length > 0 && (
          <section className="flex flex-col gap-3">
            <PanelHeading>Catalogs</PanelHeading>
            <div className="grid gap-4 md:grid-cols-2">
              {[
                ...plotted.all.catalogs,
                ...(brightBody?.metadata.catalogs ?? []).filter(
                  (c) => !plotted.all.catalogs.some((own) => own.id === c.id),
                ),
              ].map((catalog) => (
                <CatalogCard key={catalog.id} catalog={catalog} />
              ))}
            </div>
          </section>
        )}
      </PageBody>
    </AppPage>
  );
}

function Reading({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card className="gap-2 px-5 py-5">
      <h3 className="text-sm font-medium">{title}</h3>
      <p className="text-sm leading-relaxed text-muted-foreground">{children}</p>
    </Card>
  );
}

/**
 * Over the empty diagram while its stars load, so it doesn't look stuck: a spinner and how
 * much of the stream has arrived, or why it didn't. The server's page has it too, so it shows
 * from the first paint, centered in the space the inspector leaves.
 */
function StarsLoading({ received, error }: { received: number; error: string | null }) {
  return (
    <Stage className="pointer-events-none flex items-center justify-center p-6">
      <div
        role="status"
        className={cn(SURFACE, "flex max-w-xs items-center gap-3 px-4 py-3 text-sm")}
      >
        {error ? (
          <>
            <CircleAlertIcon className="size-4 shrink-0 text-destructive" />
            <span className="text-foreground">The stars didn't load: {error}</span>
          </>
        ) : (
          <>
            <LoaderCircleIcon className="size-5 shrink-0 animate-spin text-nebula-soft" />
            <span className="flex flex-col gap-0.5">
              <span className="text-foreground">Loading the stars…</span>
              <span className="text-xs text-muted-foreground">
                {received > 0 ? `${megabytes(received)} so far` : "Every star in CNS5 and GCNS"}
              </span>
            </span>
          </>
        )}
      </div>
    </Stage>
  );
}
