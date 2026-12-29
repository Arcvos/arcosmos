import { useEffect, useMemo, useRef, useState } from "react";
import { CrosshairIcon, SquareDashedMousePointerIcon } from "lucide-react";
import { pathSegment, type ApiCall } from "#/components/apps/ApiCallsSheet";
import { keyOfRow, labelOfRow } from "#/components/apps/nearby/allStars";
import { centerKey } from "#/components/apps/nearby/stars";
import { LabPointer, Reading } from "#/components/apps/PageCards";
import { besideSunOf, useStarObject } from "#/components/apps/pick/starObject";
import { CatalogCard, PanelHeading } from "#/components/apps/parts";
import type { CardNote } from "#/components/apps/viewport/card";
import { StageStatus } from "#/components/apps/viewport/StageStatus";
import { AppPage, PageBody, Viewport } from "#/components/apps/viewport/Viewport";
import {
  Notices,
  ViewportPanel,
  type ExampleLink,
  type HelpItem,
  type Notice,
  type PanelHeader,
} from "#/components/apps/viewport/ViewportPanel";
import { stepAt } from "#/components/labs/engine";
import { LabActivity } from "#/components/labs/LabActivity";
import { LabFind } from "#/components/labs/LabFind";
import type { LabTool } from "#/components/labs/LabStep";
import { useAnswers } from "#/components/labs/useAnswers";
import { Facts } from "#/components/ui/facts";
import { LAB_IDS } from "#/lib/lab-ids";
import { BRIGHT_QUERY, LOCATE_QUERY, starObject, type viewDiagram } from "#/server/hr";
import { BRUSH_TOOL, countWithin, PICK_TOOL, tally, type HrLab, type Situation } from "./lab";
import { brightOfObject, placeBrightest, shownBrightest, type Brightest } from "./bright";
import { Controls } from "./Controls";
import { HrCanvas, type Pick } from "./HrCanvas";
import { DiagramInWords } from "./InWords";
import { census as countStars, indexOfRow, rowOfKey, visibility, type Plotted } from "./plot";
import { SUN } from "./scales";
import { filtersOf, gaiaIdOf, selectionOf, selectionParam, type HrSearch } from "./search";
import { pickedObjectId, PickedStar, Selection, type Picked } from "./Picks";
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
    { keys: "Enter", does: "Put out a cursor to pick with the arrow keys" },
    { keys: "Shift + drag, B", does: "Select a box of stars, by dragging or the arrow keys" },
    { keys: "Esc", does: "Clear the box being drawn, then the selection, then the pick" },
  ];
}

function megabytes(bytes: number) {
  return `${(bytes / 1e6).toFixed(1)} MB`;
}

/** What the count of stars plotted counts. */
const PLOTTED_SOURCE =
  "Rows of the nearby-stars catalogs (CNS5 and GCNS) with an absolute G and a color, after the filters. Counted by this page.";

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
 * The H-R diagram of every star in the nearby-stars catalogs, in a Viewport: its card holds
 * the filters and what's picked and selected; below, how to read the diagram, and the
 * catalogs. Given a lab's activity, it runs in the labs' frame instead (LabActivity): the
 * step's card holds the step, its controls and what's picked, and nothing is below.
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
  // The keys' cursor on the diagram, and the box, one at a time.
  const [picking, setPicking] = useState(false);
  const brush = (on: boolean) => {
    setBrushing(on);
    if (on) setPicking(false);
  };
  const pickByKeys = (on: boolean) => {
    setPicking(on);
    if (on) setBrushing(false);
  };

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
    setPicking(false);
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
              key: keyOfRow(plotted.all, plotted.rows[pick.index]),
              label: labelOfRow(plotted.all, plotted.rows[pick.index]),
              record,
            }
          : null;

  // Its object, which says whether it has a size to show beside the Sun's.
  const pickedId = pickedObjectId(picked);
  const { answer: pickedObject, calls: objectCalls } = useStarObject(
    starObject,
    pickedId,
    "Picked object",
  );
  const besideSun = useMemo(() => besideSunOf(pickedId, pickedObject), [pickedId, pickedObject]);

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
    return {
      census,
      selected,
      box: selection,
      pick: place,
      within: (pc) => countWithin(plotted, pc),
    };
  }, [plotted, census, selected, selection, pick, pickedBright]);

  /** The diagram's tools a task can offer beside its question. */
  const tools: Record<string, LabTool> = {
    [BRUSH_TOOL]: {
      label: "Draw a box",
      activeLabel: "Drawing a box…",
      icon: SquareDashedMousePointerIcon,
      active: brushing,
      onToggle: brush,
    },
    [PICK_TOOL]: {
      label: "Pick with the keyboard",
      activeLabel: "Picking with the keyboard…",
      icon: CrosshairIcon,
      active: picking,
      onToggle: pickByKeys,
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
    ...objectCalls,
  ];

  // While the stars load, the diagram itself says so (StageStatus), not the panel.
  const notices: Notice[] = [];
  if (stars.error) {
    notices.push({ tone: "error", text: `The stars didn't load: ${stars.error}` });
  }
  if (brightError) {
    notices.push({ tone: "info", text: `The brightest stars didn't load: ${brightError}` });
  }
  if (found?.notice) notices.push(found.notice);
  // What the diagram leaves out or adds. A step's own text is what to read, so its card has none.
  const notes: CardNote[] = [];
  if (plotted) {
    notes.push({
      tone: "info",
      title: `${plotted.unplotted.toLocaleString("en-US")} rows aren't plotted`,
      text: `Of the catalogs' ${plotted.all.count.toLocaleString("en-US")} rows, these have no G magnitude or no color. ${plotted.convertedCount} bright stars Gaia has no G for are placed by CNS5's values from Hipparcos.`,
    });
  }
  if (brightest && brightOn) {
    notes.push({
      tone: "info",
      title: "✦ marks the sky's brightest stars",
      text: `${brightest.marked} of the ${brightest.stars.length + brightest.unplaced} brightest (Hipparcos, Hp ≤ 3) aren't in those catalogs: they lie beyond them, or are too bright for Gaia. Each is marked from its Hipparcos magnitude and color converted to Gaia's, with bars a sigma long, and isn't counted with the nearby stars.`,
    });
  }

  const count = (n: number) => n.toLocaleString("en-US");
  const share = (n: number, of: number) => (of > 0 ? `${((100 * n) / of).toFixed(1)}%` : "—");
  // The app's card: in a lab, the frame's pill and card say what the step is, and only its
  // facts are taken from here.
  const header: PanelHeader = {
    lead: "Hertzsprung–Russell (HR) diagram",
    title: `${eye ? "Naked-eye stars" : "Stars"} ${d ? `within ${d} pc` : "near the Sun"}`,
    kind: "Hertzsprung–Russell diagram",
    figure: census && {
      value: count(census.shown),
      unit: census.shown === 1 ? "star plotted" : "stars plotted",
      source: PLOTTED_SOURCE,
    },
    detail: census ? `${count(census.shown)} stars` : undefined,
    // In an activity, only a step that reads the counts shows them, the total among them.
    facts:
      census && (!activity || step?.facts)
        ? [
            ...(activity
              ? [{ label: "Stars plotted", value: count(census.shown), source: PLOTTED_SOURCE }]
              : []),
            {
              label: "Fainter than Sun",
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

  // What's picked or selected, at the start of the app's card, or the end of a lab's.
  const picks = (picked || (selection && plotted && mask && census)) && (
    <>
      {picked && (
        <PickedStar
          picked={picked}
          besideSun={besideSun}
          catalogs={{
            nearby: plotted?.all.catalogs ?? [],
            bright: brightBody?.metadata.catalogs ?? [],
          }}
          onClear={() => setPick(null)}
        />
      )}
      {selection && plotted && mask && census && (
        <Selection
          plotted={plotted}
          mask={mask}
          selection={selection}
          census={census}
          reach={reach}
          onClear={() => change({ sel: undefined })}
        />
      )}
    </>
  );

  // In a lab it names no group and gives no count: a question may be asking for them.
  const label = activity
    ? "Hertzsprung–Russell diagram: a point for each star, by color across and absolute magnitude down. The step's card has the drawing in words."
    : `Hertzsprung–Russell diagram of ${count(census?.shown ?? 0)} stars: color across, blue to red, and absolute G magnitude down, luminous stars at the top. Most lie along a diagonal, the main sequence, with giants above it at the red side and white dwarfs below it at the blue side.`;
  const described = () => (
    <DiagramInWords
      plotted={plotted}
      mask={mask}
      regions={state.regions !== false}
      radii={Boolean(state.radii)}
      bright={shownBright}
    />
  );

  const diagram = (
    <>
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
        onBrushing={brush}
        picking={picking}
        onPicking={pickByKeys}
        label={label}
      />
      {!plotted && (
        <StageStatus
          loading="Loading the stars"
          detail={
            stars.received > 0
              ? `${megabytes(stars.received)} so far`
              : "Every star in CNS5 and GCNS"
          }
          error={stars.error && `The stars didn't load: ${stars.error}`}
        />
      )}
    </>
  );

  // In a lab, the frame's (components/labs/LabActivity.tsx): the step's card holds what the
  // app's would, and its search picks the star in place.
  if (lab && activity) {
    return (
      <LabActivity
        activity={activity}
        index={stepIndex}
        situation={situation}
        answers={answers}
        tools={tools}
        link={lab.link}
        source={lab.source}
        described={described}
        drawing={diagram}
        picked={picks}
      >
        <Notices notices={notices} />
        {header.facts && <Facts facts={header.facts} columns={2} />}
        {step?.controls && <Controls search={state} onChange={change} />}
        <LabFind
          q={search.q}
          app="hr"
          onSearch={(q) => onSearch({ q })}
          pending={pending}
          placeholder="Star name or Gaia/HIP ID"
          label="Star to find on the diagram"
          submitLabel="Find it"
          found={
            found?.pick && situation?.pick
              ? `${situation.pick.label} is picked. Its values are at the end of this card.`
              : null
          }
        />
      </LabActivity>
    );
  }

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
            pending={pending}
            placeholder="Star name or Gaia/HIP ID"
            searchLabel="Star to find on the diagram"
            submitLabel="Find it"
            header={header}
            notices={notices}
            notes={notes}
            exampleLinks={examples}
            help={diagramHelp}
          >
            <Controls search={state} onChange={change} />
          </ViewportPanel>
        }
        pick={() => picks}
      >
        {diagram}
      </Viewport>

      <PageBody>
        {/* The H–R diagram lab, whose id is "hr", where this copy of the site has it. */}
        {LAB_IDS.includes("hr") && (
          <LabPointer lab="hr" title="Teaching with the diagram?">
            The H–R diagram lab has activities students work through on this diagram, a step at a
            time, with checked answers, a report to hand in and an instructor's key.
          </LabPointer>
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
