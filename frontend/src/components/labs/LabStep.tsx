import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  CheckIcon,
  ExternalLinkIcon,
  PrinterIcon,
  RotateCcwIcon,
  type LucideIcon,
} from "lucide-react";
import { cn } from "cn";
import { toggle } from "#/components/ui/controls";
import { FINE_PRINT, GroupLabel } from "#/components/ui/facts";
import { FOCUS, PLAIN_BUTTON, QUIET, LINK } from "#/components/ui/looks";
import { Input } from "#/components/ui/input";
import { asks, promptOf, type Activity, type Asked, type Outcome, type Step } from "./engine";
import { printHtml, reportDate, reportHtml, type ReportSource } from "./report";
import { AnswerInput, useStepForm } from "./stepForm";
import { useStepFocus } from "./shell/useStepFocus";
import type { Sending, useAnswers } from "./useAnswers";

type Answers = ReturnType<typeof useAnswers>;

/** A page of the site, as a lab names it: each lab's route has its own params and search. */
export interface PageLink {
  to: string;
  params?: Record<string, string>;
  search?: Record<string, unknown>;
}

/** A router link to a PageLink. The route is the lab's to get right; it isn't checked here. */
export function PageAnchor({
  link,
  ...props
}: { link: PageLink } & Omit<React.ComponentProps<"a">, "href">) {
  return (
    <Link
      to={link.to as "/"}
      params={(link.params ?? {}) as never}
      search={(link.search ?? {}) as never}
      {...props}
    />
  );
}

/** A tool of the instrument's that a task offers beside its question: "Draw a box". */
export interface LabTool {
  label: string;
  /** Its label while it's on. */
  activeLabel: string;
  icon: LucideIcon;
  active: boolean;
  onToggle: (on: boolean) => void;
}

/** A step's text and question. The card they sit in scrolls as a whole. */
const BODY = "flex flex-col gap-3";

/**
 * An activity's step at `index` with its question, or, one past the last step, the report:
 * what a lab's card (components/labs/shell/) holds. The frame's steps lead on.
 */
export function LabStepBody<S, D>({
  activity,
  index,
  situation,
  situationAt,
  answers,
  tools,
  answerWith,
  link,
  source,
}: {
  activity: Activity<S, D>;
  index: number;
  situation: S | null;
  /** The situation as a step's own state sets it, for the report's text (planets it rings). */
  situationAt?: (state: D) => S | null;
  answers: Answers;
  tools?: Record<string, LabTool>;
  /** What a task is done with, between its question and its button: planets to mark, by name. */
  answerWith?: React.ReactNode;
  link: (index: number) => PageLink;
  source: ReportSource;
}) {
  const step = activity.steps[index] as Step<S, D> | undefined;
  if (!step) {
    return (
      <Report
        activity={activity}
        situation={situation}
        situationAt={situationAt}
        answers={answers}
        link={link}
        source={source}
      />
    );
  }
  const { question } = step;
  const next = { link: link(index + 1), last: index === activity.steps.length - 1 };
  if (question.kind === "look") {
    return (
      <div className={BODY}>
        <Prompt step={step} situation={situation} />
        <NextStep {...next} />
      </div>
    );
  }
  return (
    <StepBody
      // A step's own inputs start empty, and a written answer's from what was saved, which is
      // read after the first render.
      key={`${step.id}:${answers.ready}`}
      step={step}
      question={question}
      situation={situation}
      outcome={answers.outcomes[step.id]}
      onRecord={(outcome) => answers.record(step.id, outcome)}
      tools={tools}
      answerWith={answerWith}
      next={next}
    />
  );
}

/**
 * The way on from a step's words, for a keyboard: the steps' own Next is behind it, at the top.
 * Seen only while it has the focus.
 */
export function NextStep({ link, last }: { link: PageLink; last: boolean }) {
  return (
    <PageAnchor link={link} className={cn(PLAIN_BUTTON, "shrink-0 self-start not-focus:sr-only")}>
      {last ? "Go to your report" : "Next step"}
    </PageAnchor>
  );
}

/** A step's paragraphs. */
function Prompt<S, D>({ step, situation }: { step: Step<S, D>; situation: S | null }) {
  return promptOf(step, situation).map((paragraph, i) => (
    <p key={i} className="text-sm leading-relaxed text-foreground/85">
      {paragraph}
    </p>
  ));
}

function StepBody<S, D>({
  step,
  question,
  situation,
  outcome,
  onRecord,
  tools,
  answerWith,
  next,
}: {
  step: Step<S, D>;
  question: Asked<S>;
  situation: S | null;
  outcome: Outcome | undefined;
  onRecord: (outcome: Omit<Outcome, "attempts" | "first">) => void;
  tools?: Record<string, LabTool>;
  answerWith?: React.ReactNode;
  /** The step after this one, or the report after the last. */
  next: { link: PageLink; last: boolean };
}) {
  const form = useStepForm({ step, question, situation, outcome, onRecord });
  const { done, ids, locked, problem } = form;
  // The result may come up below what the step's box shows: bring it into view.
  const result = useRef<HTMLDivElement>(null);
  const shown = outcome ? `${outcome.attempts}:${outcome.verdict}` : "";
  useEffect(() => {
    if (shown) result.current?.scrollIntoView({ block: "nearest" });
  }, [shown]);

  // A right answer takes its form away, and the focus with it: the result has it from there.
  const answering = useRef(false);
  useEffect(() => {
    if (answering.current && locked) result.current?.focus({ preventScroll: true });
    answering.current = !locked;
  }, [locked]);

  const tool = question.kind === "task" && question.tool ? tools?.[question.tool] : undefined;

  return (
    <div className={BODY}>
      <Prompt step={step} situation={situation} />

      <form onSubmit={form.submit} className="flex flex-col gap-2">
        <p id={ids.ask} className="text-sm leading-relaxed font-semibold">
          {question.ask}
        </p>

        <AnswerInput question={question} form={form} outcome={outcome} />

        {!locked && answerWith}

        {tool && !locked && (
          <button
            type="button"
            aria-pressed={tool.active}
            onClick={() => tool.onToggle(!tool.active)}
            className={cn(toggle(tool.active), "self-start")}
          >
            <tool.icon />
            {tool.active ? tool.activeLabel : tool.label}
          </button>
        )}

        {/* Here before there is anything to say, or a screen reader may miss it. A right answer
            is read by the focus moving to it, so it isn't said twice. */}
        <div role={locked ? undefined : "status"} className="flex flex-col gap-2 empty:-mt-2">
          {problem && (
            <p key={form.problems} id={ids.problem} className="text-xs leading-relaxed text-warm">
              {problem}
            </p>
          )}
          {outcome && (
            <div
              // A wrong answer in the same words as the last is said again.
              key={outcome.attempts}
              ref={result}
              role="group"
              aria-labelledby={`${ids.ask}-feedback`}
              aria-describedby={outcome.explain ? `${ids.ask}-explain` : undefined}
              tabIndex={-1}
              className={cn(
                FOCUS,
                "flex flex-col gap-1.5 rounded-xl border px-3 py-2.5 text-xs leading-relaxed",
                outcome.verdict === "incorrect"
                  ? "border-warm/50 bg-warm/10"
                  : "border-nebula/50 bg-nebula/15",
              )}
            >
              <p className="flex items-start gap-1.5">
                {outcome.verdict === "correct" && (
                  <CheckIcon className="mt-0.5 size-3.5 shrink-0 text-nebula-soft" />
                )}
                <span id={`${ids.ask}-feedback`}>{outcome.feedback}</span>
              </p>
              {outcome.explain && (
                <p id={`${ids.ask}-explain`} className="text-foreground/85">
                  {outcome.explain}
                </p>
              )}
              {done && step.link && (
                <a
                  href={step.link.href}
                  target="_blank"
                  rel="noreferrer"
                  className={cn(LINK, "inline-flex items-center gap-1 self-start")}
                >
                  {step.link.label}
                  <ExternalLinkIcon className="size-3" />
                </a>
              )}
            </div>
          )}
        </div>
        {done && <NextStep {...next} />}

        {!locked && (
          <button type="submit" className={cn(PLAIN_BUTTON, "self-start")}>
            {form.submitLabel}
          </button>
        )}
      </form>
    </div>
  );
}

const VERDICT_WORDS: Record<Outcome["verdict"], string> = {
  correct: "Correct",
  incorrect: "Not right yet",
  revealed: "Predicted",
  recorded: "Written",
};

/** What the report says of where a class's answers go, by whether they've arrived: an anonymous student's. */
const SENDING_WORDS: Record<Sending, string> = {
  sent: "Your class's results have your answers, without your name.",
  sending: "Your answers are on their way to your class's results, without your name.",
  failing:
    "Some of your answers haven't reached your class's results yet. Keep this page open: it keeps trying.",
  stopped:
    "This assignment has stopped taking answers, so your class's results may not have all of yours. Your report does.",
};

/** The same for a student whose professor has their name. With every answer there, nothing is handed in. */
const NAMED_WORDS: Record<Sending, string> = {
  sent: "Your professor has your name and your answers, so there's nothing to hand in.",
  sending: "Your answers are on their way to your professor, with your name.",
  failing:
    "Some of your answers haven't reached your professor yet. Keep this page open: it keeps trying.",
  stopped:
    "This assignment has stopped taking answers, so your professor may not have all of yours. Your report does: print it, and hand it in.",
};

/** Where a student's answers are, as the report says it. */
function whereabouts({ sending, named }: Answers, finished: boolean) {
  if (!sending) {
    return "Your answers aren't sent anywhere: they stay in this tab until you close it.";
  }
  if (!named) return SENDING_WORDS[sending];
  return sending === "sent" && !finished
    ? "Your professor has your name and your answers so far. They see that you've finished once you've answered every question."
    : NAMED_WORDS[sending];
}

/** The end of an activity: what was answered, a name, and the report to print. */
function Report<S, D>({
  activity,
  situation,
  situationAt,
  answers,
  link,
  source,
}: {
  activity: Activity<S, D>;
  situation: S | null;
  situationAt?: (state: D) => S | null;
  answers: Answers;
  link: (index: number) => PageLink;
  source: ReportSource;
}) {
  const { steps } = activity;
  const asking = steps.filter(asks);
  const answered = asking.filter((s) => answers.outcomes[s.id]).length;
  // After a headline's steps, the report's card is new: the focus goes to it as to a step's.
  const [body, setBody] = useState<HTMLDivElement | null>(null);
  useStepFocus(body?.closest<HTMLElement>("section") ?? null, activity.id, steps.length);
  return (
    <div ref={setBody} className={BODY}>
      <p className="text-sm leading-relaxed text-foreground/85">
        You answered {answered} of {asking.length} questions. Print your report, or save it as a PDF
        from the print dialog, {answers.named ? "to keep for studying." : "to hand in."}
      </p>
      <p
        role="status"
        className={cn(
          "text-sm leading-relaxed",
          answers.sending === "failing" || answers.sending === "stopped"
            ? "text-warm"
            : "text-foreground/85",
        )}
      >
        {whereabouts(answers, answered === asking.length)}
      </p>
      <ol className="flex flex-col gap-0.5">
        {steps.map((s, i) => {
          if (!asks(s)) return null;
          const outcome = answers.outcomes[s.id];
          return (
            <li key={s.id}>
              <PageAnchor
                link={link(i)}
                className="flex items-baseline justify-between gap-3 rounded-md px-1.5 py-1.5 text-xs hover:bg-muted"
              >
                <span className="min-w-0 truncate">
                  {i + 1}. {s.title}
                </span>
                <span
                  className={cn(
                    "shrink-0",
                    !outcome
                      ? "text-muted-foreground"
                      : outcome.verdict === "incorrect"
                        ? "text-warm"
                        : "text-nebula-soft",
                  )}
                >
                  {outcome ? VERDICT_WORDS[outcome.verdict] : "Not answered"}
                </span>
              </PageAnchor>
            </li>
          );
        })}
      </ol>
      {/* A student the professor has by name typed it to start, and the report has it. */}
      {!answers.named && (
        <label className="flex flex-col gap-1.5">
          <GroupLabel>Your name, for the report</GroupLabel>
          <Input
            value={answers.student}
            onChange={(event) => answers.setStudent(event.target.value)}
            autoComplete="off"
            maxLength={120}
            className="h-10"
          />
          {answers.sending && (
            <span className={FINE_PRINT}>It goes on the report, and nowhere else.</span>
          )}
        </label>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className={PLAIN_BUTTON}
          onClick={() =>
            printHtml(
              reportHtml({
                activity,
                situation,
                situationAt,
                source,
                outcomes: answers.outcomes,
                student: answers.student,
                date: reportDate(),
              }),
            )
          }
        >
          <PrinterIcon />
          Print or save as PDF
        </button>
        {/* For a class, starting over is done from its link, as a new student. */}
        {!answers.sending && (
          <PageAnchor
            link={link(0)}
            onClick={() => answers.clear()}
            className={cn(PLAIN_BUTTON, QUIET)}
          >
            <RotateCcwIcon />
            Start over
          </PageAnchor>
        )}
      </div>
    </div>
  );
}
