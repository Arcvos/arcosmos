// An activity's step as a headline over the drawing, straight on it: the question as large as a
// page's title, what it's worked out from under it, then where the answer goes. Answered, the
// headline gives what the answer shows. For a lab whose words and drawing are all there is to
// it, where the side card (LabActivity.tsx) puts the words out of the way. The same steps and
// the same form (stepForm.tsx), so an activity runs in either.
import { useState } from "react";
import { CheckIcon, ExternalLinkIcon } from "lucide-react";
import { cn } from "cn";
import { Button } from "#/components/ui/button";
import { LINK, ON_THE_SKY } from "#/components/ui/looks";
import { promptOf, settled, type Activity, type Asked, type Outcome, type Step } from "./engine";
import { NextStep, type PageLink } from "./LabStep";
import { useLabPiece } from "./shell/LabFrame";
import { useStepFocus } from "./shell/useStepFocus";
import { AnswerInput, useStepForm } from "./stepForm";
import type { useAnswers } from "./useAnswers";

/** What the headline says: a few words, and a sentence or two under them. */
export interface Words {
  lead: string;
  text: string[];
}

/** The most a headline holds before it's set a size smaller, in characters. */
const SHORT = 42;

const COMES_IN =
  "animate-in duration-700 fill-mode-both fade-in slide-in-from-bottom-2 motion-reduce:animate-none";

/**
 * The headline of the step at `index`. `moving` takes its place while the drawing is showing
 * the answer, to say what to watch for, so the result arrives once the drawing has.
 *
 * A task's `tool` isn't offered here: no instrument with a headline has one yet.
 *
 * It's a piece of the lab's frame, so the drawing can keep below it, and as tall as most steps
 * need, so what's under it stays where it is as the words change.
 */
export function LabHeadline<S, D>({
  activity,
  index,
  situation,
  answers,
  link,
  moving,
}: {
  activity: Activity<S, D>;
  /** The step shown, from 0. */
  index: number;
  /** What the instrument shows, to check answers against; null while it loads. */
  situation: S | null;
  answers: ReturnType<typeof useAnswers>;
  /** The page of the step at an index; one past the last is the report. */
  link: (index: number) => PageLink;
  moving: Words | null;
}) {
  const piece = useLabPiece();
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  useStepFocus(box, activity.id, index);
  const step = activity.steps[index];
  const { question } = step;
  return (
    <div
      ref={(el) => {
        setBox(el);
        piece(el);
      }}
      // Takes the focus as an answer's form goes, so a keyboard is left here, not at the top.
      tabIndex={-1}
      data-step-words
      role="region"
      aria-label={`Step ${index + 1}: ${step.title}`}
      className={cn(
        ON_THE_SKY,
        "absolute inset-x-4 top-19 z-10 mx-auto flex max-h-[calc(100%-13rem)] min-h-74 max-w-6xl flex-col items-center gap-2 overflow-y-auto overscroll-contain text-center outline-none scrollbar-thin focus-visible:rounded-xl focus-visible:ring-2 focus-visible:ring-ring md:top-23 md:min-h-54 md:gap-3 min-[112rem]:top-26 min-[112rem]:max-w-[108rem] min-[112rem]:min-h-68 min-[112rem]:gap-4",
      )}
    >
      {question.kind === "look" ? (
        <Look step={step} situation={situation} moving={moving} />
      ) : (
        <Question
          // A step's own inputs start empty, and a written answer's from what was saved, which
          // is read after the first render.
          key={`${step.id}:${answers.ready}`}
          step={step}
          question={question}
          situation={situation}
          outcome={answers.outcomes[step.id]}
          onRecord={(outcome) => {
            answers.record(step.id, outcome);
            if (outcome.verdict !== "incorrect") box?.focus({ preventScroll: true });
          }}
          moving={moving}
        />
      )}
      {/* The way on from here for a keyboard: the steps' own Next is behind it, at the top. */}
      {(question.kind === "look" || settled(answers.outcomes[step.id])) && (
        <NextStep link={link(index + 1)} last={index + 1 === activity.steps.length} />
      )}
    </div>
  );
}

/**
 * A text with each name like TRAPPIST-1 or Kepler-90 kept whole on its line: a word joiner after
 * the hyphen, where letters meet a number, so the line doesn't break there.
 */
function whole(text: string) {
  return text.replace(/(?<=\p{L})-(?=\d)/gu, "-\u2060");
}

/** The headline and the words under it, each coming in as it changes. */
function Said({ lead, text, id }: Words & { id?: string }) {
  return (
    <>
      <p
        key={lead}
        id={id}
        className={cn(
          COMES_IN,
          "heading shrink-0 text-2xl",
          lead.length > SHORT
            ? "md:text-3xl min-[112rem]:text-4xl"
            : "md:text-4xl min-[112rem]:text-5xl",
        )}
      >
        {whole(lead)}
      </p>
      {text.length > 0 && (
        <div
          key={text.join()}
          className={cn(
            COMES_IN,
            "flex max-w-4xl shrink-0 flex-col gap-1 text-base text-balance text-foreground/85 delay-300 md:text-xl min-[112rem]:max-w-6xl min-[112rem]:text-2xl",
          )}
        >
          {text.map((paragraph) => (
            <p key={paragraph}>{whole(paragraph)}</p>
          ))}
        </div>
      )}
    </>
  );
}

/** A step with nothing to answer: its first paragraph is the headline. */
function Look<S, D>({
  step,
  situation,
  moving,
}: {
  step: Step<S, D>;
  situation: S | null;
  moving: Words | null;
}) {
  const [lead = step.title, ...text] = promptOf(step, situation);
  return <Said {...(moving ?? { lead, text })} />;
}

function Question<S, D>({
  step,
  question,
  situation,
  outcome,
  onRecord,
  moving,
}: {
  step: Step<S, D>;
  question: Asked<S>;
  situation: S | null;
  outcome: Outcome | undefined;
  onRecord: (outcome: Omit<Outcome, "attempts" | "first">) => void;
  moving: Words | null;
}) {
  const form = useStepForm({ step, question, situation, outcome, onRecord });
  const right = outcome?.verdict === "correct";

  // The live region is there before the answer is, so its words are read out as they come.
  const result = () => {
    if (!outcome || !settled(outcome) || form.editing) return null;
    const answered = answeredOf(step, situation);
    const words = moving ?? { lead: answered ?? outcome.feedback, text: [outcome.explain] };
    return (
      <>
        {/* Its place is kept while the drawing moves: what the data gives waits for it. */}
        {answered && (
          <p className="min-h-5 shrink-0 text-sm font-semibold text-balance text-nebula-soft md:min-h-6 md:text-base">
            {right && <CheckIcon className="mr-1.5 inline size-4 align-[-0.15em]" />}
            {moving ? right && "That's right." : outcome.feedback}
          </p>
        )}
        <Said {...words} />
        {!moving && (step.link || question.kind === "text") && (
          <div className="flex shrink-0 items-center gap-4 text-sm">
            {question.kind === "text" && (
              <Button type="button" size="sm" onClick={form.edit}>
                Change my answer
              </Button>
            )}
            {step.link && (
              <a
                href={step.link.href}
                target="_blank"
                rel="noreferrer"
                className={cn(LINK, "inline-flex items-center gap-1")}
              >
                {step.link.label}
                <ExternalLinkIcon className="size-3.5" />
              </a>
            )}
          </div>
        )}
      </>
    );
  };
  const given = result();

  const told = form.problem ?? (outcome?.verdict === "incorrect" ? outcome.feedback : null);
  const written = question.kind === "text";
  const asked = () => (
    <>
      <Said id={form.ids.ask} lead={question.ask} text={promptOf(step, situation)} />
      <form
        onSubmit={form.submit}
        className={cn(
          "mt-1 flex w-full shrink-0 flex-col items-center gap-2 md:gap-3",
          written ? "max-w-2xl" : "md:flex-row md:flex-wrap md:justify-center",
        )}
      >
        <AnswerInput question={question} form={form} outcome={outcome} row />
        <Button
          type="submit"
          size="lg"
          // The thing to do next only once there is an answer to check.
          variant={form.filled || question.kind === "task" ? "main" : "plain"}
        >
          {form.submitLabel}
        </Button>
      </form>
      <p
        id={form.ids.problem}
        role="status"
        className="min-h-5 shrink-0 text-sm font-semibold text-warm md:min-h-6 md:text-base"
      >
        {told && <span key={form.problems}>{told}</span>}
      </p>
    </>
  );
  return (
    <>
      <div role="status" className="contents">
        {given}
      </div>
      {!given && asked()}
    </>
  );
}

/** A step's answer in a few words, if it gives one and the page has the numbers for it. */
function answeredOf<S, D>({ answered }: Step<S, D>, situation: S | null) {
  if (typeof answered !== "function") return answered ?? null;
  return situation === null ? null : answered(situation);
}
