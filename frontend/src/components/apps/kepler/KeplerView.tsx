import { useEffect, useMemo, useRef, useState } from "react";
import { PauseIcon, PlayIcon } from "lucide-react";
import { cn } from "cn";
import { q } from "@arcosmos/astronomy";
import { listInProse } from "#/components/apps/head-text";
import { NO_INSETS, type Box, type Insets } from "#/components/apps/viewport/insets";
import { useViewport } from "#/components/apps/viewport/Viewport";
import { useLabWords } from "#/components/labs/shell/LabWords";
import { settled, stepAt } from "#/components/labs/engine";
import { ActivitySteps, LabActivity } from "#/components/labs/LabActivity";
import { LabHeadline } from "#/components/labs/LabHeadline";
import { LabStepBody } from "#/components/labs/LabStep";
import { LabCard } from "#/components/labs/shell/LabCard";
import { useCramped, useLabPiece, useLabShell, useWide } from "#/components/labs/shell/LabFrame";
import { useAnswers } from "#/components/labs/useAnswers";
import { toggle } from "#/components/ui/controls";
import { FINE_PRINT } from "#/components/ui/facts";
import { LABEL_GLASS } from "#/components/ui/looks";
import type { viewKepler } from "#/server/kepler";
import { KeplerInWords } from "./InWords";
import { KeplerPlot } from "./KeplerPlot";
import {
  isProblem,
  markedWith,
  situationOf,
  type KeplerLab,
  type KeplerState,
  type Orbit,
  type PlotView,
  type Situation,
} from "./lab";
import { OrbitsDrawing, type Series } from "./OrbitsDrawing";
import { openBand, secondsPerDay } from "./plot";

/** What the page's loader gives the instrument (server/kepler.ts). */
export type KeplerData = Awaited<ReturnType<typeof viewKepler>>;

/** The Sun's planets the orbits show: those inside this many au, Mercury to Mars. */
const INNER_AU = 2;

/** Space between the drawing and the pieces around it, and between its two parts, in px. */
const GAP = { phone: 8, wide: 28 };

/** The least width the orbits and the plot stand side by side in, in px. */
const SIDE_BY_SIDE = 640;

/** The row of planets' names under the orbits, in px. */
const NAMES_ROW = 44;

/**
 * The Kepler instrument in a lab's frame (routes/_lab.tsx), running an activity: a star's
 * planets going around it at their true distances and relative speeds, and a plot of each
 * one's year against its distance, which can fill as the student clicks planets, go to steps
 * of ten, take the Sun's planets beside them, and draw Kepler's law through each star's.
 *
 * Each step's words are a headline over the drawing (LabHeadline), as in the star size lab:
 * the words, the orbits and the plot are all there is to the activity.
 */
export function KeplerView({
  data,
  state,
  lab,
  onStep,
  onState,
}: {
  data: KeplerData;
  /** The instrument's state, as the step's address sets it. */
  state: KeplerState;
  lab: KeplerLab;
  /** Goes to the step at an index, from the drawing's keys. */
  onStep: (index: number) => void;
  /** Changes the address's state in place, for what the student changes on the instrument. */
  onState: (patch: Record<string, string | number | boolean | undefined>) => void;
}) {
  const { chrome } = useLabShell();
  const words = useLabWords();
  const wide = useWide();
  const cramped = useCramped();
  const { activity, link } = lab;
  const answers = useAnswers(`${lab.id}/${activity.id}`);
  const { index, step } = stepAt(activity, lab.index);
  const report = step === null;
  const answered = step !== null && settled(answers.outcomes[step.id]);
  // Once a step that had the plot fill is answered, every planet goes on it.
  const marked = answered || report ? undefined : state.marked;
  const made = useMemo(
    () => situationOf(data, { marked }, activity.needs),
    [data, marked, activity.needs],
  );
  // The report stands over what the last step came to.
  const plot = (answered || report ? state.after : undefined) ?? state.plot;
  // A step that has the plot fill as planets are clicked, until it's answered.
  const marking = state.marked !== undefined && !answered && !report;

  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => setPicked(null), [index]);

  // The arrow keys move between steps, from anywhere but a field or a choice's options.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [role=radiogroup], [contenteditable]")) return;
      const next = index + (event.key === "ArrowRight" ? 1 : -1);
      if (next < 0 || next > activity.steps.length) return;
      event.preventDefault();
      onStep(next);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, activity.steps.length, onStep]);

  // From a tablet up the report's card covers the drawing, which stays where it was.
  const before = useRef<Box[]>([]);
  if (!report) before.current = chrome;

  if (isProblem(made)) {
    return (
      <LabCard label="Why the orbits can't be drawn" eyebrow="Can't draw the orbits">
        <p className="text-sm leading-relaxed text-foreground/85">
          <span className="font-semibold text-foreground">{made.title}.</span> {made.text}
        </p>
      </LabCard>
    );
  }
  const situation = made;
  const unasked = activity.steps[index]?.unasked?.(situation) ?? null;
  const order = situation.planets.map((p) => p.label);

  const pick = (label: string) => {
    setPicked(label);
    if (marking && order.includes(label)) {
      const marked = markedWith(state, label, order);
      if (marked !== state.marked) onState({ marked });
    }
  };

  const drawing = { situation, orbits: state.orbits, plot, marking, picked, onPick: pick, wide };
  const sources = sourcesOf(situation, state.orbits === "sun" ? "sun" : "host");

  // Where a headline would cover the drawing, the question is in the side card.
  if (cramped && !unasked) {
    return (
      <LabActivity
        activity={activity}
        index={index}
        situation={situation}
        answers={answers}
        described={() => <KeplerInWords s={situation} orbits={state.orbits} plot={plot} />}
        link={link}
        source={lab.source}
        drawing={<DrawingBesideCard {...drawing} />}
      >
        {!report && <p className={FINE_PRINT}>{sources}</p>}
      </LabActivity>
    );
  }

  return (
    <>
      <KeplerDrawing {...drawing} avoid={report && wide ? before.current : chrome} />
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
          {unasked ? (
            <LabCard label="Why this step has no question" eyebrow={step.title}>
              <p className="text-sm leading-relaxed text-foreground/85">
                <span className="font-semibold text-foreground">{unasked.title}.</span>{" "}
                {unasked.text}
              </p>
            </LabCard>
          ) : (
            <LabHeadline
              activity={activity}
              index={index}
              situation={situation}
              answers={answers}
              link={link}
              moving={null}
            />
          )}
          {!unasked && (
            <Sources>
              {sources} {words.link}
            </Sources>
          )}
          {words.drawer(() =>
            isProblem(made) ? null : <KeplerInWords s={made} orbits={state.orbits} plot={plot} />,
          )}
        </>
      )}
    </>
  );
}

/** The drawing in the room LabActivity's card leaves. */
function DrawingBesideCard(props: Omit<Parameters<typeof KeplerDrawing>[0], "avoid" | "insets">) {
  return <KeplerDrawing {...props} insets={useViewport().insets} />;
}

/** The orbits and the plot, in the band the headline and the sources leave, or the `insets`. */
function KeplerDrawing({
  situation: s,
  orbits,
  plot,
  marking,
  picked,
  onPick,
  avoid = [],
  insets = NO_INSETS,
  wide: wideWindow,
}: {
  situation: Situation;
  orbits: KeplerState["orbits"];
  plot: PlotView;
  marking: boolean;
  picked: string | null;
  onPick: (label: string) => void;
  avoid?: Box[];
  insets?: Insets;
  wide: boolean;
}) {
  const frame = useRef<HTMLDivElement | null>(null);
  const [playing, setPlaying] = useState(true);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const measure = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    measure();
    return () => watch.disconnect();
  }, []);
  const band = openBand(avoid, size.height);
  const free = {
    left: insets.left,
    width: size.width - insets.left - insets.right,
    top: Math.max(band.top, insets.top),
    bottom: Math.min(band.bottom, size.height - insets.bottom),
  };

  // Side by side only where both fit: beside the card, a small laptop's window has room for one.
  const wide = wideWindow && free.width >= SIDE_BY_SIDE;

  const series: Series = orbits === "sun" ? "sun" : "host";
  const drawn = series === "sun" ? s.sun.filter((o) => o.au.value < INNER_AU) : s.planets;
  const starRadiusAu =
    series === "host" && s.host.radius ? q(s.host.radius.value, "R_sun").to("AU").value : null;

  const layout = layoutOf(free, plot !== "none", wide);
  const pickedOrbit =
    picked === null
      ? null
      : (s.planets.find((o) => o.label === picked) ??
        s.sun.find((o) => o.label === picked) ??
        null);

  return (
    <div ref={frame} className="absolute inset-0">
      {layout && (
        <div
          className="absolute flex items-center justify-center"
          style={{
            left: layout.left,
            top: layout.top,
            width: layout.width,
            height: layout.height,
            flexDirection: layout.row ? "row" : "column",
            gap: layout.gap,
          }}
        >
          <div className="flex shrink-0 flex-col items-center">
            {layout.orbits && (
              <OrbitsDrawing
                orbits={drawn}
                series={series}
                starRadiusAu={starRadiusAu}
                temperature={series === "sun" ? s.sunTemperature : s.host.temperature}
                marked={marking && series === "host" ? s.marked : null}
                picked={picked}
                onPick={onPick}
                playing={playing}
                width={layout.orbits.width}
                height={layout.orbits.height}
                label={orbitsLabel(s, series, drawn)}
              />
            )}
            <PlanetNames
              orbits={drawn}
              marking={marking && series === "host"}
              marked={s.marked}
              picked={picked}
              onPick={onPick}
              motion={layout.orbits ? { playing, onToggle: () => setPlaying(!playing) } : null}
            />
          </div>
          {layout.plot && plot !== "none" && (
            <div className="relative shrink-0">
              <KeplerPlot
                situation={s}
                plot={plot}
                picked={picked}
                onPick={onPick}
                width={layout.plot.width}
                height={layout.plot.height}
                wide={wide}
              />
              {pickedOrbit && <Readout orbit={pickedOrbit} wide={wide} />}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

interface Layout {
  left: number;
  top: number;
  width: number;
  height: number;
  row: boolean;
  gap: number;
  /** The orbits' drawing; null on a phone beside the plot. */
  orbits: { width: number; height: number } | null;
  plot: { width: number; height: number } | null;
}

/**
 * Where the orbits and the plot go in the band left free: side by side from a tablet up, the
 * orbits square at the left, the plot as wide as suits it; on a phone, the plot alone under
 * the planets' names. Null before the frame is measured.
 */
function layoutOf(
  free: { left: number; width: number; top: number; bottom: number },
  withPlot: boolean,
  wide: boolean,
): Layout | null {
  if (free.width <= 0 || free.bottom <= 0) return null;
  const gap = wide ? GAP.wide : GAP.phone;
  const top = free.top + gap;
  const height = Math.max(120, free.bottom - free.top - 2 * gap);
  const side = wide ? 48 : 8;
  const width = Math.min(free.width - 2 * side, 1500);
  const left = free.left + (free.width - width) / 2;
  const box = { left, top, width, height, gap };

  if (!withPlot) {
    const across = Math.min(width, height - NAMES_ROW);
    return { ...box, row: !wide, orbits: { width: across, height: across }, plot: null };
  }
  if (wide) {
    const across = Math.max(160, Math.min(height - NAMES_ROW, width * 0.38));
    const plotWidth = Math.min(width - across - gap, height * 1.75);
    return {
      ...box,
      row: true,
      orbits: { width: across, height: across },
      plot: { width: Math.max(200, plotWidth), height },
    };
  }
  // A phone has room for one of them: the plot, with the planets' names to pick them by.
  const plotHeight = Math.max(120, Math.min(height - NAMES_ROW - gap, Math.round(width * 1.15)));
  return { ...box, row: false, orbits: null, plot: { width, height: plotHeight } };
}

/**
 * The planets by name, under the orbits: each picks its planet, as a click on it does, and puts
 * it on the plot where a step has the plot fill. First, a button to pause the orbits, where they
 * are drawn and move.
 */
function PlanetNames({
  orbits,
  marking,
  marked,
  picked,
  onPick,
  motion,
}: {
  orbits: Orbit[];
  marking: boolean;
  marked: string[];
  picked: string | null;
  onPick: (label: string) => void;
  /** Whether the orbits run; null where they aren't drawn. */
  motion: { playing: boolean; onToggle: () => void } | null;
}) {
  return (
    <div className="flex h-11 items-end justify-center gap-1.5">
      {motion && (
        <button
          type="button"
          aria-label={motion.playing ? "Pause the orbits" : "Play the orbits"}
          title={motion.playing ? "Pause" : "Play"}
          onClick={motion.onToggle}
          className={cn(
            toggle(false),
            "min-w-9.5 px-2.5 max-md:min-w-8 max-md:px-2 motion-reduce:hidden",
          )}
        >
          {motion.playing ? <PauseIcon /> : <PlayIcon />}
        </button>
      )}
      <div
        role="group"
        aria-label={marking ? "Put a planet on the plot" : "Pick a planet"}
        className="flex flex-wrap items-end justify-center gap-1.5"
      >
        {orbits.map((o) => {
          const on = marking ? marked.includes(o.label) : picked === o.label;
          return (
            <button
              key={o.id}
              type="button"
              aria-pressed={on}
              aria-label={marking ? `Put ${o.name} on the plot` : o.name}
              onClick={() => onPick(o.label)}
              className={cn(toggle(on), "min-w-9.5 px-2.5 max-md:min-w-8 max-md:px-2")}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** The picked planet's values as published, in the plot's top left corner. */
function Readout({ orbit, wide }: { orbit: Orbit; wide: boolean }) {
  return (
    <div
      role="status"
      className={cn(
        LABEL_GLASS,
        "pointer-events-none absolute flex flex-col gap-0.5 px-2.5 py-1.5 text-xs",
        wide ? "top-4 left-[4.5rem]" : "top-2 left-[3.25rem]",
      )}
    >
      <span className="font-semibold text-foreground">{orbit.name}</span>
      <span className="text-foreground/85">Distance {orbit.published.au}</span>
      <span className="text-foreground/85">Year {orbit.published.year}</span>
    </div>
  );
}

/** What the orbits show, for a screen reader. */
function orbitsLabel(s: Situation, series: Series, drawn: Orbit[]) {
  const names = listInProse(drawn.map((o) => o.label));
  const star = series === "sun" ? "the Sun" : s.host.name;
  return `Planets ${names} going around ${star}, at their true distances and relative speeds`;
}

/** How fast the orbits run, and where their values come from, in one quiet line. */
function sourcesOf(s: Situation, series: Series) {
  const drawn = series === "sun" ? s.sun.filter((o) => o.au.value < INNER_AU) : s.planets;
  const perDay = secondsPerDay(drawn);
  const perYear = perDay * s.daysPerYear;
  const speed =
    perDay >= 0.5
      ? `Sped up: a day takes ${perDay.toFixed(1)} seconds.`
      : `Sped up: a year takes ${perYear.toFixed(0)} seconds.`;
  const named = (orbits: Orbit[]) =>
    listInProse([
      ...new Set(orbits.flatMap((o) => [o.sources.au, o.sources.year]).map((t) => t.split(",")[0])),
    ]);
  const archive = s.planets.every((o) => o.catalog === "nasa-exoplanet-archive")
    ? ", through the NASA Exoplanet Archive"
    : "";
  return `${speed} Where each planet is on its orbit is made up. ${s.host.name}'s planets from ${named(s.planets)}${archive}; the Sun's from ${named(s.sun)}.`;
}

/** The line of where the values come from, at the foot. */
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
