// An activity's step in the labs' frame (routes/_lab.tsx, components/labs/shell/): the
// instrument's drawing, the steps along the top, and the step's card. The card holds the
// question (LabStepBody), then what the instrument adds under it (its controls, the step's
// facts), a row for the drawing's own buttons (ViewportControls), and what's picked. One
// past the last step, it holds the report.
//
// From a wider screen up, the steps and the card sit at the top right, and the drawing is
// given the frame's free area left of the card and below the top row, as an app's Viewport
// gives a visual what its card leaves (useViewport().insets): a chart or an orbit
// diagram keeps every planet out from under the card. On a phone the frame's own reserves
// stand, the steps across the top and the card across the bottom.
import { useEffect, useMemo, useState } from "react";
import { useViewport, ViewportScope } from "#/components/apps/viewport/Viewport";
import type { Insets } from "#/components/apps/viewport/insets";
import { asks, settled, type Activity } from "./engine";
import { InWords } from "./InWords";
import { LabStepBody, type LabTool, type PageLink } from "./LabStep";
import type { ReportSource } from "./report";
import { LabCard } from "./shell/LabCard";
import { useLabShell, useWide } from "./shell/LabFrame";
import { LabSteps, type StepsPlace } from "./shell/LabSteps";
import { useStepFocus } from "./shell/useStepFocus";
import type { useAnswers } from "./useAnswers";

/** Space kept between the drawing's free area and the pieces over it, in px. */
const GAP = 12;

/**
 * Pieces that start this near the frame's top are its top row: the way out, the steps and
 * full screen, which the card sits below.
 */
const TOP_ROW = 40;

/**
 * Before the pieces are measured (the server's page, the first paint): the top row's
 * height, and how far from the frame's right edge the card reaches (its place at the top
 * right, LabCard), so the drawing starts about where it stays.
 */
const GUESS = { top: 72 + GAP, right: 72 + 400 + GAP };

/**
 * An activity's steps along the frame's top, at its right over the instrument unless `place`
 * says the middle, each answered one full, and each one with no question once it's passed; Finish on the last leads to the
 * report.
 */
export function ActivitySteps<S, D>({
  activity,
  index,
  answers,
  link,
  place = "right",
}: {
  activity: Activity<S, D>;
  /** The step shown, from 0; one past the last is the report. */
  index: number;
  answers: ReturnType<typeof useAnswers>;
  link: (index: number) => PageLink;
  place?: StepsPlace;
}) {
  const { steps } = activity;
  return (
    <LabSteps
      steps={steps.map((s, i) => ({
        title: s.title,
        done: asks(s) ? settled(answers.outcomes[s.id]) : i < index,
      }))}
      index={index}
      link={link}
      place={place}
      finish={{ link: link(steps.length), label: "Finish" }}
      after={{ eyebrow: "Report", title: "Your report" }}
    />
  );
}

/** The activity's step in the frame, the instrument's drawing beside it. */
export function LabActivity<S, D>({
  activity,
  index,
  situation,
  situationAt,
  answers,
  tools,
  answerWith,
  described,
  link,
  source,
  drawing,
  picked,
  children,
}: {
  activity: Activity<S, D>;
  /** The step shown, from 0; one past the last is the report. */
  index: number;
  /** What the instrument shows, to check answers against; null while it loads. */
  situation: S | null;
  /** The situation as a step's own state sets it, where the steps' text reads that (LabStepBody). */
  situationAt?: (state: D) => S | null;
  answers: ReturnType<typeof useAnswers>;
  /** The instrument's tools a task can offer, by name. */
  tools?: Record<string, LabTool>;
  /** What a task is done with, under its question: the planets of an orbit diagram, by name. */
  answerWith?: React.ReactNode;
  /**
   * What the drawing shows, in words, for someone who can't see it (InWords.tsx): what a
   * sighted student reads off it, never a count or place the question asks for.
   */
  described?: () => React.ReactNode;
  /** The page of the step at an index; one past the last is the report. */
  link: (index: number) => PageLink;
  source: ReportSource;
  /** The instrument's drawing, given the free area and the card's row for its buttons. */
  drawing: React.ReactNode;
  /** Last in the card: what's picked or selected. */
  picked?: React.ReactNode;
  /** Under the step's question: the instrument's notes, facts, controls and search. */
  children?: React.ReactNode;
}) {
  const outer = useViewport();
  const { chrome } = useLabShell();
  const wide = useWide();
  const [controls, setControls] = useState<HTMLElement | null>(null);

  // The card's reach from the frame's right edge, measured from inside it: LabCard places
  // itself, and the frame measures every piece without saying which is which.
  const [probe, setProbe] = useState<HTMLElement | null>(null);
  const [cardRight, setCardRight] = useState<number | null>(null);
  useEffect(() => {
    const card = probe?.parentElement;
    const frame = card?.offsetParent;
    if (!card || !(frame instanceof HTMLElement)) return;
    const measure = () => setCardRight(Math.max(0, frame.clientWidth - card.offsetLeft));
    const watch = new ResizeObserver(measure);
    watch.observe(card);
    watch.observe(frame);
    measure();
    return () => watch.disconnect();
  }, [probe]);

  useStepFocus(probe?.parentElement ?? null, activity.id, index);

  const topRow = chrome.filter((box) => box.top < TOP_ROW);
  const top = topRow.length > 0 ? Math.max(...topRow.map((box) => box.bottom)) + GAP : GUESS.top;
  const right = cardRight === null ? GUESS.right : cardRight + GAP;
  const insets = useMemo(
    (): Insets => (wide ? { top, right, bottom: 0, left: 0 } : outer.insets),
    [wide, top, right, outer.insets],
  );

  const { steps } = activity;
  const step = index < steps.length ? steps[index] : null;
  return (
    <>
      <ViewportScope
        value={{
          fullscreen: outer.fullscreen,
          toggleFullscreen: outer.toggleFullscreen,
          exitFullscreen: outer.exitFullscreen,
          insets,
          controls,
        }}
      >
        {drawing}
      </ViewportScope>
      <ActivitySteps activity={activity} index={index} answers={answers} link={link} />
      <LabCard
        label={step ? `Step ${index + 1}: ${step.title}` : "Your report"}
        eyebrow={activity.title}
        place="top-right"
      >
        <span ref={setProbe} hidden />
        <LabStepBody
          activity={activity}
          index={index}
          situation={situation}
          situationAt={situationAt}
          answers={answers}
          tools={tools}
          answerWith={answerWith}
          link={link}
          source={source}
        />
        {described && index < activity.steps.length && <InWords key={index}>{described}</InWords>}
        {children}
        <div
          ref={setControls}
          role="group"
          aria-label="The drawing's view"
          className="flex flex-wrap items-center gap-1 empty:hidden"
        />
        {picked}
      </LabCard>
    </>
  );
}
