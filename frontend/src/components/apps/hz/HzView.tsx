import { useEffect, useMemo, useRef, useState } from "react";
import { CrosshairIcon, SquareDashedMousePointerIcon } from "lucide-react";
import { pathSegment, type ApiCall } from "#/components/apps/ApiCallsSheet";
import { LabPointer, Reading } from "#/components/apps/PageCards";
import { CatalogCard, PanelHeading } from "#/components/apps/parts";
import { stepAt } from "#/components/labs/engine";
import { LabActivity } from "#/components/labs/LabActivity";
import { LabFind } from "#/components/labs/LabFind";
import type { LabTool } from "#/components/labs/LabStep";
import { useAnswers } from "#/components/labs/useAnswers";
import { LAB_IDS } from "#/lib/lab-ids";
import type { CardNote } from "#/components/apps/viewport/card";
import { Facts } from "#/components/ui/facts";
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
import type { viewChart } from "#/server/habitable-zone";
import { ChartInWords } from "./InWords";
import { PlanetPick, SelectionPick, SolarPick, SystemPick } from "./Picks";
import {
  census as countPlanets,
  indexOfId,
  MODEL_COOLEST,
  MODEL_HOTTEST,
  placePlanets,
  visibility,
} from "./chart";
import { Controls } from "./Controls";
import { HzChart, type Pick } from "./HzChart";
import { BRUSH_TOOL, PICK_TOOL, chartPick, type HzLab, type Situation } from "./lab";
import { usePlanets } from "./planets";
import { filtersOf, METHODS, selectionOf, selectionParam, type HzSearch } from "./search";
import { solarPlanets } from "./solar";
import { usePapers } from "./usePapers";

export type ChartResult = Awaited<ReturnType<typeof viewChart>>;

/** How long after the last change of a control the URL takes it up, milliseconds. */
const URL_DELAY = 250;

/** The chart's keys and gestures, for the panel's help. */
function chartHelp(): HelpItem[] {
  return [
    { keys: "Drag", does: "Pan" },
    { keys: "Scroll", does: "Zoom (or pinch, or double-click)" },
    { keys: "+ −", does: "Zoom in and out" },
    { keys: "0", does: "Show the habitable zone" },
    { keys: "A", does: "Show every planet" },
    { keys: "Click", does: "Pick a planet" },
    { keys: "Shift + drag, B", does: "Select a box of planets" },
    { keys: "Esc", does: "Clear the box being drawn, then the selection, then the pick" },
  ];
}

const count = (n: number) => n.toLocaleString("en-US");

/** What the count of planets plotted counts. */
const PLOTTED_SOURCE =
  "Planets in the NASA Exoplanet Archive's composite table with a published starlight and star temperature, after the filters. Counted by this page.";

/** What a search comes to on the chart: its system's planets, the one to pick, or why not. */
function searchedOf(result: ChartResult) {
  const { searched } = result;
  if (!searched) return null;
  const { q, body } = searched;
  if ("error" in body) {
    return { q, error: body.error.message, name: q, planets: [], target: null };
  }
  const { system, stars, system_planets: systemPlanets } = body.data;
  const planets = [...stars.flatMap((s) => s.planets), ...systemPlanets];
  const name = system?.object.canonical_name ?? stars[0]?.object.canonical_name ?? q;
  const target = body.metadata.found_by === "host_star" ? body.metadata.target.id : null;
  return { q, error: null, name, planets, target };
}

/**
 * The habitable zone chart, in a Viewport: every planet in the NASA Exoplanet Archive with a
 * published starlight and star temperature, over the zone (Kopparapu et al. 2014). Its card
 * holds the filters and what's picked or selected; below, how to read it and the catalog. Given a lab's activity, it runs in the labs' frame instead (LabActivity): the
 * step's card holds the step, its controls and what's picked, and nothing is below.
 */
export function HzView({
  search,
  onSearch,
  result,
  pending,
  examples,
  lab,
}: {
  search: HzSearch;
  /** Puts changed values in the URL; `undefined` removes one. */
  onSearch: (patch: Partial<HzSearch>) => void;
  result: ChartResult;
  pending: boolean;
  examples: ExampleLink[];
  /** An activity to run on the chart, on a lab's page. */
  lab?: HzLab;
}) {
  const { planets, error } = usePlanets();
  const plotted = useMemo(() => (planets ? placePlanets(planets) : null), [planets]);

  // A control answers at once, from `draft`; the URL follows a moment after the last change.
  const [draft, setDraft] = useState<Partial<HzSearch>>({});
  const waiting = useRef<{ timer: number; patch: Partial<HzSearch> } | null>(null);
  const commit = useRef(onSearch);
  commit.current = onSearch;
  const change = (patch: Partial<HzSearch>) => {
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
  const searchKey = JSON.stringify(search);
  useEffect(() => {
    if (!waiting.current) setDraft({});
  }, [searchKey]);
  useEffect(() => () => window.clearTimeout(waiting.current?.timer), []);

  // An activity's step, or its report one past the last. A step's link carries the whole
  // chart, so a control changed a moment before must not follow into the next step.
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
  const state: HzSearch = { ...search, ...draft };

  const { sizes, calcr, calc, method, ly, sel } = state;
  const filters = useMemo(
    () => filtersOf({ sizes, calcr, calc, method, ly }),
    [sizes, calcr, calc, method, ly],
  );
  const selection = useMemo(() => selectionOf(sel), [sel]);
  const mask = useMemo(() => (plotted ? visibility(plotted, filters) : null), [plotted, filters]);
  const census = useMemo(
    () => (plotted && mask ? countPlanets(plotted, mask, filters, selection) : null),
    [plotted, mask, filters, selection],
  );

  const solar = useMemo(() => solarPlanets(result.sun), [result.sun]);

  // A search rings its system's planets and picks the planet it named, once the planets are in.
  const searched = useMemo(() => searchedOf(result), [result]);
  const members = useMemo(() => {
    if (!searched || !plotted) return { plotted: [] as number[], missing: [] as string[] };
    const indices = searched.planets.map((p) => ({ p, index: indexOfId(plotted, p.id) }));
    return {
      plotted: indices.filter((m) => m.index >= 0).map((m) => m.index),
      missing: indices.filter((m) => m.index < 0).map((m) => m.p.canonical_name),
    };
  }, [searched, plotted]);
  const [ringsShown, setRingsShown] = useState(true);
  const ringed = ringsShown ? members.plotted : [];

  const [pick, setPick] = useState<Pick | null>(null);
  const [brushing, setBrushing] = useState(false);
  // The keys' cursor on the chart, and the box, one at a time.
  const [picking, setPicking] = useState(false);
  const brush = (on: boolean) => {
    setBrushing(on);
    if (on) setPicking(false);
  };
  const pickByKeys = (on: boolean) => {
    setPicking(on);
    if (on) setBrushing(false);
  };
  const [lastSearch, setLastSearch] = useState<{ s: typeof searched; p: typeof plotted } | null>(
    null,
  );
  if (lastSearch?.s !== searched || lastSearch?.p !== plotted) {
    setLastSearch({ s: searched, p: plotted });
    setRingsShown(true);
    if (searched?.target && plotted) {
      const index = indexOfId(plotted, searched.target);
      setPick(index >= 0 ? { kind: "planet", index } : null);
    } else if (lab) {
      // A step's pick is its own: the last step's mustn't answer this one's question.
      setPick(null);
    }
  }
  // A new step starts with nothing picked or half selected, but for the planet it searches.
  const [lastStep, setLastStep] = useState(stepKey);
  if (stepKey !== lastStep) {
    setLastStep(stepKey);
    const index = searched?.target && plotted ? indexOfId(plotted, searched.target) : -1;
    setPick(index >= 0 ? { kind: "planet", index } : null);
    setBrushing(false);
    setPicking(false);
  }

  const pickedRow = pick?.kind === "planet" && plotted ? plotted.rows[pick.index] : null;
  const { papers, calls: paperCalls } = usePapers(
    pickedRow === null || !plotted ? null : plotted.planets.id[pickedRow],
    pickedRow === null || !plotted ? null : plotted.planets.hostId[pickedRow],
  );
  const pickedSolar = pick?.kind === "solar" ? solar.find((s) => s.id === pick.id) : undefined;

  // What an activity's answers are checked against: the counts, the box and the pick.
  const situation = useMemo<Situation | null>(() => {
    if (!plotted || !census) return null;
    const picked = pick && chartPick(pick, plotted, solar);
    const box = selection && {
      x0: selection.xLo,
      x1: selection.xHi,
      y0: selection.yLo,
      y1: selection.yHi,
    };
    return { view: "chart", census, box, picks: picked ? [picked] : [], system: null };
  }, [plotted, census, selection, pick, solar]);

  /** The chart's tools a task can offer beside its question. */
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
      label: "Every planet",
      path: "/exoplanets/all",
      body: null,
      binary: {
        summary: planets
          ? `An Apache Arrow stream of ${count(planets.count)} planets, ${(planets.bytes / 1e6).toFixed(1)} MB: every planet in the NASA Exoplanet Archive's composite table, with its starlight, its star's temperature and luminosity, its orbit, radius, mass, equilibrium temperature and distance, each with its errors, limit and whether the archive calculated it, and its star's distance as the API derives it. The chart plots the ${plotted ? count(plotted.count) : ""} with a starlight and a star temperature. pyarrow, polars and DuckDB read it directly.`
          : "An Apache Arrow stream of every planet in the NASA Exoplanet Archive, still loading.",
        file: "exoplanets.arrow",
      },
    },
    { label: "The Sun's planets", path: "/objects/Sun/system", body: result.sun },
    ...(result.searched
      ? [
          {
            label: "Searched system",
            path: `/objects/${pathSegment(result.searched.q)}/system`,
            body: result.searched.body,
          },
        ]
      : []),
    ...paperCalls,
  ];

  const notices: Notice[] = [];
  if (error) notices.push({ tone: "error", text: `The planets didn't load: ${error}` });
  if (searched?.error) {
    notices.push({ tone: "error", text: `“${searched.q}”: ${searched.error}` });
  } else if (searched && plotted && members.plotted.length === 0) {
    notices.push({
      tone: "info",
      text: `None of ${searched.name}'s planets has a published starlight and star temperature, so none is on the chart.`,
    });
  }
  // What the chart leaves out. A step's own text is what to read, so its card has none of them.
  const notes: CardNote[] = [];
  if (plotted && planets) {
    notes.push({
      tone: "info",
      title: `${count(plotted.unplotted)} planets aren't plotted`,
      text: `Of the archive's ${count(planets.count)} planets, these have no published starlight or no star temperature.`,
    });
  }
  if (census && census.clamped > 0) {
    notes.push({
      tone: "info",
      title: `${count(census.clamped)} orbit stars outside the model`,
      text: `The model covers stars from ${count(MODEL_COOLEST)} to ${count(MODEL_HOTTEST)} K. Where these planets sit against the zone uses the nearest end's edges, an extrapolation.`,
    });
  }

  const methodLabel = METHODS.find(([m]) => m === state.method)?.[1];
  // The app's card: in a lab, the frame's pills and card say what the step is, and only
  // its facts are taken from here.
  const header: PanelHeader = {
    lead: "Habitable zone chart",
    title: `Planets${methodLabel ? ` found by ${methodLabel.toLowerCase()}` : ""}${state.ly ? ` within ${count(state.ly)} ly` : ""}`,
    kind: "By starlight and star temperature",
    figure: census && {
      value: count(census.total),
      unit: census.total === 1 ? "planet plotted" : "planets plotted",
      source: PLOTTED_SOURCE,
    },
    detail: census ? `${count(census.total)} planets` : undefined,
    // In an activity, only a step that reads the counts shows them, the total among them.
    facts:
      census && (!activity || step?.facts)
        ? [
            ...(activity
              ? [{ label: "Planets plotted", value: count(census.total), source: PLOTTED_SOURCE }]
              : []),
            {
              label: "In the zone",
              value: count(census.conservative),
              source:
                "In the conservative zone: shown planets whose starlight lies between the runaway and maximum greenhouse edges for their star's temperature (Kopparapu et al. 2014, for an Earth-mass planet). Counted by this page.",
            },
            {
              label: "Optimistic zone",
              value: count(census.optimistic),
              source:
                "Shown planets whose starlight lies between the recent Venus and early Mars edges, the conservative zone included. Counted by this page.",
            },
            {
              label: "Rocky in zone",
              value: count(census.bySize.rocky.conservative),
              source:
                "Shown planets in the conservative zone with a measured radius of at most 1.6 Earth radii: the likeliest to be rocky. Counted by this page.",
            },
          ]
        : undefined,
    origin: result.origin,
    calls,
  };

  // What's picked or selected, at the start of the app's card, or the end of a lab's.
  const picked = (pick || (selection && census) || (searched && members.plotted.length > 0)) && (
    <>
      {pick?.kind === "planet" && plotted && (
        <PlanetPick
          plotted={plotted}
          index={pick.index}
          papers={papers}
          onClear={() => setPick(null)}
        />
      )}
      {pickedSolar && <SolarPick planet={pickedSolar} onClear={() => setPick(null)} />}
      {searched && plotted && ringsShown && members.plotted.length > 0 && (
        <SystemPick
          name={searched.name}
          plotted={plotted}
          members={members.plotted}
          missing={members.missing}
          picked={pick?.kind === "planet" ? pick.index : null}
          onPick={(index) => setPick({ kind: "planet", index })}
          onClear={() => setRingsShown(false)}
        />
      )}
      {selection && plotted && mask && census && (
        <SelectionPick
          plotted={plotted}
          mask={mask}
          selection={selection}
          census={census}
          onClear={() => change({ sel: undefined })}
        />
      )}
    </>
  );

  // In a lab it gives no count: a question may be asking for one.
  const label = activity
    ? "Chart of planets: a point for each, by the starlight it gets across and its star's temperature up, with the habitable zone as a band. The step's card has the drawing in words."
    : `Chart of ${count(census?.total ?? 0)} planets: the starlight each gets across, more at the left, and its star's temperature up, with the habitable zone as a slanted band.`;
  const described = () => <ChartInWords plotted={plotted} mask={mask} solar={solar} />;

  const chart = (
    <>
      <HzChart
        plotted={plotted}
        mask={mask}
        shown={census?.total ?? 0}
        selection={selection}
        pick={pick}
        solar={solar}
        ringed={ringed}
        masses={Boolean(state.masses)}
        calculatedRadii={filters.calculatedRadii}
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
          loading="Loading the planets"
          error={error && `The planets didn't load: ${error}`}
        />
      )}
    </>
  );

  // In a lab, the frame's (components/labs/LabActivity.tsx): the step's card holds what the
  // app's would, and its search finds a planet in place.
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
        drawing={chart}
        picked={picked}
      >
        <Notices notices={notices} />
        {header.facts && <Facts facts={header.facts} columns={2} />}
        {step?.controls && <Controls search={state} onChange={change} />}
        <LabFind
          q={search.q}
          app="habitable-zone"
          onSearch={(q) => onSearch({ q })}
          pending={pending}
          placeholder="Planet or star name"
          label="Planet or star to find on the chart"
          submitLabel="Find it"
          found={
            searched && members.plotted.length > 0
              ? `${searched.name}'s planets are ringed on the chart${pick?.kind === "planet" ? ", and one is picked" : ""}. They are listed at the end of this card.`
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
            to="/apps/habitable-zone"
            q={search.q}
            keep={{
              sizes: search.sizes,
              calcr: search.calcr,
              calc: search.calc,
              method: search.method,
              ly: search.ly === undefined ? undefined : String(search.ly),
              sel: search.sel,
              masses: search.masses,
            }}
            pending={pending}
            placeholder="Planet or star name"
            searchLabel="Planet or star to find on the chart"
            submitLabel="Find it"
            header={header}
            notices={notices}
            notes={notes}
            exampleLinks={examples}
            help={chartHelp}
          >
            <Controls search={state} onChange={change} />
          </ViewportPanel>
        }
        pick={() => picked}
      >
        {chart}
      </Viewport>

      <PageBody>
        <section className="flex flex-col gap-3">
          <PanelHeading>Reading the chart</PanelHeading>
          <div className="grid gap-4 md:grid-cols-2">
            <Reading title="The two axes">
              Across is the starlight a planet receives, with Earth's as 1, on a log scale: more to
              the left, so a star's inner planets lie left of its outer ones. Up is its star's
              temperature. Both are the NASA Exoplanet Archive's, as published. The Sun's planets
              are marked at the starlight the Sun gives their orbits.
            </Reading>
            <Reading title="Why the zone slants">
              The habitable zone is where a planet like Earth could keep liquid water on its
              surface. A cooler star gives more of its light in the infrared, which an atmosphere's
              water and carbon dioxide absorb and its ice reflects less, so a planet around it warms
              on less starlight. The band slants toward less starlight for cooler stars (Kopparapu
              et al. 2014).
            </Reading>
            <Reading title="Conservative and optimistic">
              The darker band is the conservative zone, between the runaway greenhouse, where oceans
              would boil away, and the maximum greenhouse, beyond which carbon dioxide can't keep a
              planet warm. The lighter band widens it to the optimistic zone: Venus seems to have
              had water until about a billion years ago, and Mars early in its history. The model
              covers stars from {count(MODEL_COOLEST)} to {count(MODEL_HOTTEST)} K, and the band is
              drawn only there.
            </Reading>
            <Reading title="What the chart leaves out">
              In the zone isn't the same as habitable. The model assumes an Earth-like planet, and
              says nothing of whether a planet has an atmosphere or water, of a red dwarf's flares,
              or of a planet that always faces its star. A planet's starlight here is its average:
              on an eccentric orbit it swings in and out. Most planets plotted are giants, which
              have no surface at all; a radius the archive calculated from the mass is drawn hollow,
              since it's only an estimate.
            </Reading>
            <Reading title="How far each planet is">
              "Within" goes by the star's distance as the Arcosmos API derives it, mostly from
              SIMBAD's parallax, not by the distance the archive gives. The archive takes most of
              its distances from the TESS Input Catalog, and some are far off: Lalande 21185 is 18.5
              light-years away there, where its parallax gives 8.3. A picked planet's card shows
              both where they differ by more than 5%. Where no catalog has a good parallax, the
              distance is the archive's own.
            </Reading>
          </div>
        </section>

        {/* The habitable zone lab, whose id is "habitable-zone", where this copy of the site has it. */}
        {LAB_IDS.includes("habitable-zone") && (
          <LabPointer lab="habitable-zone" title="Teaching with the chart?">
            The habitable zone lab has activities students work through on this chart and on real
            systems' orbits, a step at a time, with checked answers, a report to hand in and an
            instructor's key.
          </LabPointer>
        )}

        {planets && planets.catalogs.length > 0 && (
          <section className="flex flex-col gap-3">
            <PanelHeading>Catalogs</PanelHeading>
            <div className="grid gap-4 md:grid-cols-2">
              {planets.catalogs.map((catalog) => (
                <CatalogCard key={catalog.id} catalog={catalog} />
              ))}
            </div>
          </section>
        )}
      </PageBody>
    </AppPage>
  );
}
