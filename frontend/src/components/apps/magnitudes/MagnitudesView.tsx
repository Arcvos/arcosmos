import { useMemo, useRef, useState } from "react";
import { cn } from "cn";
import { settled, stepAt } from "#/components/labs/engine";
import { useLabWords } from "#/components/labs/shell/LabWords";
import { ActivitySteps } from "#/components/labs/LabActivity";
import { LabHeadline, type Words } from "#/components/labs/LabHeadline";
import { LabStepBody } from "#/components/labs/LabStep";
import { LabCard } from "#/components/labs/shell/LabCard";
import { useLabPiece, useLabShell, useWide } from "#/components/labs/shell/LabFrame";
import { NoteCard, NoteTitle, NoteValues } from "#/components/labs/shell/LabNote";
import { useAnswers } from "#/components/labs/useAnswers";
import { SELECT } from "#/components/ui/controls";
import { FINE_PRINT } from "#/components/ui/facts";
import type { viewMagnitudes } from "#/server/magnitudes";
import { StarsInWords } from "./InWords";
import {
  inSet,
  marksOf,
  nearestReachLy,
  situationOf,
  type MagnitudesLab,
  type MagnitudesState,
  type Show,
  type Situation,
  type StarSet,
} from "./lab";
import { starsOf, type Folded, type GSource, type MagStar, type Stars } from "./model";
import { StarChart } from "./StarChart";
import { derivedText, fullText, minus, publishedText } from "./text";

/** What the page's loader gives the instrument (server/magnitudes.ts). */
export type MagnitudesData = Awaited<ReturnType<typeof viewMagnitudes>>;

/**
 * The magnitudes instrument in a lab's frame (routes/_lab.tsx), running an activity: the 20
 * stars that look brightest in our sky and the 20 nearest the Sun, as a chart of how bright
 * each looks against its order or its distance, and then as each would look from 10 parsecs.
 * Answering a step can move the stars or add the other list, so the drawing gives the answer
 * before the words do.
 *
 * Each step's words are a headline over the chart (LabHeadline), as the star size lab's are:
 * they and the chart are all there is to the activity. A star picked on the chart, or from the
 * menu under it, gets a note with its values.
 */
export function MagnitudesView({
  data,
  state,
  lab,
  onStep,
  onState,
}: {
  data: MagnitudesData;
  /** The instrument's state, as the step's address sets it. */
  state: MagnitudesState;
  lab: MagnitudesLab;
  /** Goes to the step at an index, from the drawing's keys. */
  onStep: (index: number) => void;
  /** Changes the address's state in place, for what the student changes on the instrument. */
  onState: (patch: Record<string, string | number | boolean | undefined>) => void;
}) {
  const { chrome } = useLabShell();
  const words = useLabWords();
  const wide = useWide();
  const loaded = useMemo(() => loadedOf(data), [data]);
  const situation = useMemo(
    () => ("stars" in loaded ? situationOf(loaded, state.pick) : null),
    [loaded, state.pick],
  );

  const { activity, link } = lab;
  const answers = useAnswers(`${lab.id}/${activity.id}`);
  const { index, step } = stepAt(activity, lab.index);
  const answered = step !== null && settled(answers.outcomes[step.id]);
  const report = step === null;
  // Answered, a step can move the stars or add the other list; the report stands over what
  // the last step came to.
  const show: Show = ((answered || report) && state.after) || state.show;
  const set: StarSet = ((answered || report) && state.adds) || state.set;
  const [traveling, setTraveling] = useState(false);
  // From a tablet up the report's card covers the chart, which stays where it was. On a phone
  // the chart fits above the card. Either way it's dimmed.
  const before = useRef<typeof chrome>([]);
  if (!report) before.current = chrome;

  if (!situation) {
    return (
      <LabCard label="Why the stars can't be drawn" eyebrow="Can't draw the stars">
        <p className="text-sm leading-relaxed text-foreground/85">
          {"problem" in loaded ? loaded.problem : "The stars didn't load."}
        </p>
      </LabCard>
    );
  }

  const onKey = (by: number) => {
    const next = index + by;
    if (next >= 0 && next <= activity.steps.length) onStep(next);
  };
  const shown = situation.stars.filter((s) => inSet(s, set));
  const picked = situation.picked && inSet(situation.picked, set) ? situation.picked : null;
  const pick = (key: string | undefined) => onState({ pick: key });
  return (
    <>
      <StarChart
        stars={situation.stars}
        show={show}
        set={set}
        marks={marksOf(state)}
        pick={picked?.key}
        eye={situation.eye}
        sun={situation.sun}
        standardLy={situation.standardLy}
        reachLy={nearestReachLy(situation)}
        tenLine={state.after === "ten" || show === "ten"}
        avoid={report && wide ? before.current : chrome}
        wide={wide}
        quiet={report}
        label={chartLabel(show, set)}
        note={
          picked && !report ? (
            <PickNote star={picked} wide={wide} folded={situation.folded} />
          ) : null
        }
        onPick={pick}
        onTravel={setTraveling}
        onStep={onKey}
      />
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
            moving={traveling && show === "ten" ? TO_TEN : null}
          />
          <Foot>
            <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2">
              {set === "both" && <Legend />}
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="sr-only md:not-sr-only">Look at a star</span>
                <select
                  value={picked?.key ?? ""}
                  onChange={(event) => pick(event.target.value || undefined)}
                  className={cn(SELECT, "h-8.5 w-52 text-xs")}
                >
                  <option value="">{wide ? "Choose one…" : "Look at a star…"}</option>
                  <StarOptions stars={shown} />
                </select>
              </label>
            </div>
            <p className={cn(FINE_PRINT, "text-balance")}>
              {sourcesOf(shown, wide, situation, set !== "brightest")} {words.link}
            </p>
          </Foot>
          {words.drawer(() =>
            situation ? (
              <StarsInWords
                stars={situation.stars.filter((s) => inSet(s, set))}
                show={show}
                s={situation}
              />
            ) : null,
          )}
          <p role="status" className="sr-only">
            {picked && pickInWords(picked)}
          </p>
        </>
      )}
    </>
  );
}

/** The stars from the loader's two answers, or why they can't be drawn. */
function loadedOf(data: MagnitudesData): Stars | { problem: string } {
  const { brightest, nearest } = data;
  if ("error" in brightest) return { problem: `The brightest stars: ${brightest.error.message}` };
  if ("error" in nearest) return { problem: `The nearest stars: ${nearest.error.message}` };
  const stars = starsOf(brightest.data, nearest.data);
  if (stars.brightest.length === 0 || stars.nearest.length === 0) {
    return { problem: "The API gave no stars for one of the lists." };
  }
  return stars;
}

/** While the stars move to 10 parsecs: what to watch for. */
const TO_TEN: Words = {
  lead: "Now move every star to 10 parsecs.",
  text: [
    "Stars nearer than 10 parsecs would look fainter from there, and sink. Stars farther away would look brighter, and rise.",
  ],
};

/** What the chart shows, for a screen reader. */
function chartLabel(show: Show, set: StarSet) {
  const which =
    set === "both"
      ? "The 20 brightest stars in the sky and the 20 nearest the Sun"
      : set === "brightest"
        ? "The 20 brightest stars in the sky"
        : "The 20 stars nearest the Sun";
  if (show === "sky")
    return `${which}, in order of how bright they look, each as high as its magnitude`;
  if (show === "distance")
    return `${which}, across by their distance, each as high as its magnitude`;
  return `${which}, across by their distance, each as high as it would look from 10 parsecs`;
}

/** The chart's foot: the legend, the menu of stars, and where the values come from. */
function Foot({ children }: { children: React.ReactNode }) {
  const piece = useLabPiece();
  return (
    <div
      ref={piece}
      className="absolute inset-x-4 bottom-3 z-10 mx-auto flex max-w-4xl flex-col items-center gap-2 text-center"
    >
      {children}
    </div>
  );
}

/** A star picked, as its note gives it, for a screen reader. */
function pickInWords({ name, g, ly, absG }: MagStar) {
  const magnitude = (m: MagStar["g"]) =>
    m ? `magnitude ${minus(m.value.toFixed(1))}` : "no magnitude";
  return `${name}: ${magnitude(g)} as it looks, ${derivedText(ly)} light-years away, ${magnitude(absG)} from 10 parsecs.`;
}

/** Which ring is which list. */
function Legend() {
  return (
    <ul className="m-0 flex list-none flex-wrap items-center justify-center gap-x-4 gap-y-1 p-0 text-xs text-foreground/85">
      <li className="flex items-center gap-1.5">
        <span aria-hidden className="size-3.5 rounded-full border-2 border-nebula-soft" />
        Brightest in the sky
      </li>
      <li className="flex items-center gap-1.5">
        <span aria-hidden className="size-3.5 rounded-full border-2 border-cool" />
        Nearest the Sun
      </li>
    </ul>
  );
}

/** The stars shown, as the menu lists them: the brightest, then the nearest. */
function StarOptions({ stars }: { stars: MagStar[] }) {
  const brightest = stars
    .filter((s) => s.brightRank !== null)
    .sort((a, b) => a.brightRank! - b.brightRank!);
  const nearest = stars
    .filter((s) => s.nearRank !== null)
    .sort((a, b) => a.nearRank! - b.nearRank!);
  const options = (some: MagStar[], group: string) =>
    some.map((s) => (
      <option key={`${group}:${s.key}`} value={s.key}>
        {s.name}
      </option>
    ));
  return (
    <>
      {brightest.length > 0 && (
        <optgroup label="Brightest in the sky">{options(brightest, "b")}</optgroup>
      )}
      {nearest.length > 0 && <optgroup label="Nearest the Sun">{options(nearest, "n")}</optgroup>}
    </>
  );
}

/** Where a star's G comes from, in a few words. */
const G_SOURCE: Record<GSource, string> = {
  gaia: "G measured by Gaia.",
  cns5: "Too bright for Gaia: G estimated from Hipparcos by CNS5.",
  estimate: "Too bright for Gaia: G estimated from Hipparcos (Riello et al. 2021).",
  v: "Too bright for Gaia, and Hipparcos saturated on it: G estimated from its V (Riello et al. 2021).",
};

/** The picked star's values: how bright it looks and from where, as published or derived. */
function PickNote({ star, wide, folded }: { star: MagStar; wide: boolean; folded: Folded[] }) {
  const lists = [
    star.brightRank !== null && `${ordinal(star.brightRank)} brightest in the sky`,
    star.nearRank !== null && `${ordinal(star.nearRank)} nearest the Sun`,
  ].filter(Boolean);
  const derived = star.gSource === "estimate" || star.gSource === "v";
  const g = star.g && (derived ? derivedText(star.g) : publishedText(star.g));
  const rows: [string, React.ReactNode][] = [
    ["Looks", g ? <span title={fullText(star.g!)}>G {g}</span> : "No G"],
    [
      "Distance",
      <span key="d" title={`${fullText(star.ly)} light-years`}>
        {derivedText(star.ly)} ly
      </span>,
    ],
    [
      "From 10 pc",
      star.absG ? <span title={fullText(star.absG)}>G {derivedText(star.absG)}</span> : "No G",
    ],
  ];
  if (star.hp && wide) rows.push(["Hipparcos", `Hp ${publishedText(star.hp)}`]);
  const companions = folded.filter((f) => f.into === star.name);
  return (
    <NoteCard className="pointer-events-auto">
      <NoteTitle>{star.name}</NoteTitle>
      {lists.length > 0 && (
        <span className="text-xs text-muted-foreground">{lists.join(", ")}</span>
      )}
      <NoteValues rows={rows} />
      {star.gSource && wide && (
        <span className="max-w-60 text-xs text-muted-foreground">{G_SOURCE[star.gSource]}</span>
      )}
      {companions.map((f) => (
        <span key={f.name} className="max-w-60 text-xs text-muted-foreground">
          {`${f.name} is ${f.arcsec === null ? "beside it" : `${Math.round(f.arcsec)}″ away`}, too close for the eye to split: the two count as one star.`}
        </span>
      ))}
    </NoteCard>
  );
}

const ordinal = (n: number) => {
  if (n === 1) return "The";
  const tens = n % 100;
  const suffix =
    tens >= 11 && tens <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10 > 3 ? 0 : n % 10] ?? "th");
  return `${n}${suffix}`;
};

/** Where the magnitudes come from, and how they differ, in one quiet line. */
function sourcesOf(
  stars: MagStar[],
  wide: boolean,
  { folded, brownDwarfs }: Situation,
  /** Whether the nearest are shown as a set, not only the bright ones among them. */
  near: boolean,
) {
  const once = folded.some((f) => stars.some((s) => s.name === f.into));
  const counting = [
    once &&
      (wide
        ? "Stars too close together for the eye to split count as one, the brighter."
        : "Stars the eye can't split count as one."),
    near &&
      brownDwarfs.length > 0 &&
      (wide
        ? `Brown dwarfs aren't stars, so ${brownDwarfs.join(" and ")} aren't among the nearest.`
        : "Brown dwarfs aren't counted."),
  ];
  const count = (source: GSource) => stars.filter((s) => s.gSource === source).length;
  const gaia = count("gaia");
  const estimated = count("cns5") + count("estimate") + count("v");
  const fromV = stars.filter((s) => s.gSource === "v").map((s) => s.name);
  const none = stars.filter((s) => s.g === null).length;
  if (!wide) {
    return [
      `All in Gaia's G band: measured by Gaia${estimated > 0 ? `, or estimated from Hipparcos for ${estimated} stars too bright for it` : ""}.`,
      ...counting,
    ]
      .filter(Boolean)
      .join(" ");
  }
  const parts = [
    `Every magnitude is in Gaia's G band, so they compare.`,
    gaia > 0 && `Gaia measured ${gaia} of these stars.`,
    estimated > 0 &&
      `${estimated} are too bright for Gaia, and their G is estimated from Hipparcos's magnitudes (by CNS5, or the API with Riello et al. 2021).`,
    fromV.length > 0 &&
      `Hipparcos saturated on ${fromV.join(" and ")} too, so ${fromV.length === 1 ? "its G is" : "theirs are"} estimated from V instead.`,
    none > 0 && `${none} ${none === 1 ? "has" : "have"} no G in the catalog.`,
    ...counting,
    "Distances are each star's own, as its page gives them.",
  ];
  return parts.filter(Boolean).join(" ");
}
