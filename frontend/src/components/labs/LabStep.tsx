import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  ExternalLinkIcon,
  PrinterIcon,
  RotateCcwIcon,
  XIcon,
  type LucideIcon,
} from "lucide-react";
import { cn } from "cn";
import { toggle } from "#/components/ui/controls";
import { FINE_PRINT, GroupLabel } from "#/components/ui/facts";
import { CHIP, MAIN, PLAIN_BUTTON, QUIET, LINK } from "#/components/ui/looks";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Textarea } from "#/components/ui/textarea";
import {
  asks,
  check,
  promptOf,
  settled,
  type Activity,
  type Asked,
  type Outcome,
  type Step,
} from "./engine";
import { printHtml, reportDate, reportHtml, type ReportSource } from "./report";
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
 * An activity in an instrument's panel: the step at `index` with its question, or, one past
 * the last step, the report. Under it, the steps as dots and the way on.
 */
export function LabStep<S, D>({
  activity,
  index,
  situation,
  answers,
  tools,
  link,
  exit,
  source,
}: {
  activity: Activity<S, D>;
  index: number;
  /** What the instrument shows, to check answers against; null while it loads. */
  situation: S | null;
  answers: Answers;
  /** The instrument's tools a task can offer, by name. */
  tools?: Record<string, LabTool>;
  /** The page of the step at an index; one past the last is the report. */
  link: (index: number) => PageLink;
  /** Where leaving the activity goes. */
  exit: PageLink;
  source: ReportSource;
}) {
  const { steps } = activity;
  const step = steps[index] as Step<S, D> | undefined;
  return (
    <div className="flex flex-col gap-3">
      <LabStepBody
        activity={activity}
        index={index}
        situation={situation}
        answers={answers}
        tools={tools}
        link={link}
        source={source}
      />

      <div className="flex items-center justify-between gap-2 border-t pt-2.5">
        <div className="flex items-center gap-1.5">
          <Button asChild variant="quiet" size="icon-sm" className="text-muted-foreground">
            <PageAnchor
              link={exit}
              aria-label="Leave the activity"
              title="Leave the activity. Your answers are kept while this tab stays open."
            >
              <XIcon />
            </PageAnchor>
          </Button>
          <nav aria-label="Steps" className="flex items-center gap-1">
            {steps.map((s, i) => {
              const outcome = answers.outcomes[s.id];
              return (
                <PageAnchor
                  key={s.id}
                  link={link(i)}
                  aria-label={`Step ${i + 1}: ${s.title}${outcome ? (settled(outcome) ? ", answered" : ", not right yet") : ""}`}
                  aria-current={i === index ? "step" : undefined}
                  title={`${i + 1}. ${s.title}`}
                  className="flex size-4 items-center justify-center"
                >
                  <span
                    className={cn(
                      "size-2 rounded-full border transition-colors",
                      settled(outcome)
                        ? "border-nebula-soft bg-nebula-soft"
                        : outcome
                          ? "border-warm bg-warm/60"
                          : "border-muted-foreground",
                      i === index &&
                        "ring-2 ring-foreground/70 ring-offset-1 ring-offset-background",
                    )}
                  />
                </PageAnchor>
              );
            })}
          </nav>
        </div>
        <div className="flex items-center gap-1.5">
          {index > 0 && (
            <PageAnchor link={link(index - 1)} className={cn(CHIP, QUIET)}>
              <ArrowLeftIcon />
              Back
            </PageAnchor>
          )}
          {step && (
            <PageAnchor
              link={link(index + 1)}
              className={cn(CHIP, (!asks(step) || settled(answers.outcomes[step.id])) && MAIN)}
            >
              {index === steps.length - 1 ? "Finish" : "Next"}
              <ArrowRightIcon />
            </PageAnchor>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * The step at `index` with its question, or, one past the last step, the report: what
 * LabStep shows above its way on, and what a lab's card (components/labs/shell/) holds
 * under the frame's steps.
 */
export function LabStepBody<S, D>({
  activity,
  index,
  situation,
  answers,
  tools,
  link,
  source,
}: {
  activity: Activity<S, D>;
  index: number;
  situation: S | null;
  answers: Answers;
  tools?: Record<string, LabTool>;
  link: (index: number) => PageLink;
  source: ReportSource;
}) {
  const step = activity.steps[index] as Step<S, D> | undefined;
  if (!step) {
    return (
      <Report
        activity={activity}
        situation={situation}
        answers={answers}
        link={link}
        source={source}
      />
    );
  }
  const { question } = step;
  if (question.kind === "look") {
    return (
      <div className={BODY}>
        <Prompt step={step} situation={situation} />
      </div>
    );
  }
  return (
    <StepBody
      // A step's own inputs start empty.
      key={step.id}
      step={step}
      question={question}
      situation={situation}
      outcome={answers.outcomes[step.id]}
      onRecord={(outcome) => answers.record(step.id, outcome)}
      tools={tools}
    />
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
}: {
  step: Step<S, D>;
  question: Asked<S>;
  situation: S | null;
  outcome: Outcome | undefined;
  onRecord: (outcome: Omit<Outcome, "attempts" | "first">) => void;
  tools?: Record<string, LabTool>;
}) {
  const done = settled(outcome);
  const [choice, setChoice] = useState<number | null>(null);
  // Writing can be changed and saved again; it starts from what was saved.
  const [text, setText] = useState(question.kind === "text" ? (outcome?.answer ?? "") : "");
  const [problem, setProblem] = useState<string | null>(null);
  // A written answer stays open to changes; every other kind closes once it's settled.
  const locked = done && question.kind !== "text";
  // The result may come up below what the step's box shows: bring it into view.
  const result = useRef<HTMLDivElement>(null);
  const shown = outcome ? `${outcome.attempts}:${outcome.verdict}` : "";
  useEffect(() => {
    if (shown) result.current?.scrollIntoView({ block: "nearest" });
  }, [shown]);

  function submit(event?: React.FormEvent) {
    event?.preventDefault();
    if (situation === null) {
      setProblem("The page is still loading. Try again in a moment.");
      return;
    }
    const checked = check(question, question.kind === "choice" ? choice : text, situation);
    if ("problem" in checked) {
      setProblem(checked.problem);
      return;
    }
    setProblem(null);
    onRecord({
      ...checked,
      explain:
        checked.verdict === "incorrect"
          ? ""
          : typeof step.explain === "string"
            ? step.explain
            : step.explain(situation),
    });
  }

  const submitLabel =
    question.kind === "predict"
      ? question.later
        ? "Save my prediction"
        : "Reveal"
      : question.kind === "text"
        ? outcome
          ? "Save again"
          : "Save"
        : question.kind === "task"
          ? question.submit
          : "Check";
  const tool = question.kind === "task" && question.tool ? tools?.[question.tool] : undefined;

  return (
    <div className={BODY}>
      <Prompt step={step} situation={situation} />

      <form onSubmit={submit} className="flex flex-col gap-2">
        <p className="text-sm leading-relaxed font-semibold">{question.ask}</p>

        {question.kind === "choice" && (
          <div role="radiogroup" aria-label={question.ask} className="flex flex-col gap-1.5">
            {question.options.map((option, i) => {
              const chosen = locked ? outcome?.answer === option : choice === i;
              return (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={chosen}
                  disabled={locked}
                  onClick={() => {
                    setChoice(i);
                    setProblem(null);
                  }}
                  className={cn(
                    toggle(chosen),
                    "h-auto min-h-9.5 justify-start py-2 text-left leading-snug whitespace-normal disabled:opacity-100",
                    locked && !chosen && "disabled:opacity-50",
                  )}
                >
                  <span
                    className={cn(
                      "size-2 shrink-0 rounded-full border",
                      chosen ? "border-white bg-white" : "border-muted-foreground",
                    )}
                  />
                  {option}
                </button>
              );
            })}
          </div>
        )}

        {(question.kind === "predict" || question.kind === "number") && !locked && (
          <label className="flex items-center gap-2 text-sm">
            <Input
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                setProblem(null);
              }}
              inputMode="decimal"
              autoComplete="off"
              aria-label={question.kind === "predict" ? "Your prediction" : "Your answer"}
              placeholder={question.kind === "predict" ? "Your prediction" : "Your answer"}
              className="h-10 w-40 font-mono"
            />
            <span className="text-muted-foreground">{question.unit}</span>
          </label>
        )}

        {question.kind === "text" && (
          <Textarea
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setProblem(null);
            }}
            aria-label="Your answer"
            placeholder="Your answer"
            maxLength={2000}
            className="min-h-20"
          />
        )}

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

        {problem && <p className="text-xs leading-relaxed text-warm">{problem}</p>}

        {outcome && (
          <div
            // Read out when it appears: the answer's result.
            ref={result}
            role="status"
            className={cn(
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
              <span>{outcome.feedback}</span>
            </p>
            {outcome.explain && <p className="text-foreground/85">{outcome.explain}</p>}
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

        {!locked && (
          <button type="submit" className={cn(PLAIN_BUTTON, "self-start")}>
            {submitLabel}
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
  answers,
  link,
  source,
}: {
  activity: Activity<S, D>;
  situation: S | null;
  answers: Answers;
  link: (index: number) => PageLink;
  source: ReportSource;
}) {
  const { steps } = activity;
  const asking = steps.filter(asks);
  const answered = asking.filter((s) => answers.outcomes[s.id]).length;
  return (
    <div className={BODY}>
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
