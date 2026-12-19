// One question of an assignment: what it asked, how the class did, every answer it gave, and
// what a full answer says.
import { useState } from "react";
import { ExternalLinkIcon } from "lucide-react";
import type { CountedAnswer, StepSummary } from "api/rpc";
import { cn } from "cn";
import { rounded } from "#/components/labs/engine";
import { PageAnchor } from "#/components/labs/LabStep";
import { Button } from "#/components/ui/button";
import { Facts, FINE_PRINT, GroupLabel, type Fact } from "#/components/ui/facts";
import { Card, CardBody, CardTitle } from "#/components/ui/card";
import { ROW_BUTTON } from "#/components/ui/looks";
import { stepLink, type Lab, type LabActivity } from "#/lib/labs";
import { boxLooks } from "./boxes";
import { BoxPlot, type Drawing } from "./BoxPlot";
import { AnswerBars, Guesses, useShortened } from "./Charts";
import { count, percent, withUnit } from "./format";
import {
  actualOf,
  histogram,
  medianOf,
  numbersOf,
  oneActual,
  optionRows,
  rowsOf,
  totalOf,
  type AnswerRow,
} from "./tally";

type LabStep = LabActivity["steps"][number];

/** The diagram a box was drawn on, as the step opened it; null for a lab that has none. */
function drawingOf(lab: Lab, step: LabStep): Drawing | null {
  if (lab.instrument === "hr") return { instrument: "hr" };
  // Its activities' states are its own searches (components/apps/hz/lab.ts).
  return lab.instrument === "habitable-zone"
    ? { instrument: "habitable-zone", state: step.state }
    : null;
}

export function QuestionCard({
  lab,
  activity,
  number,
  summary,
  answers,
  answerKey,
}: {
  lab: Lab;
  activity: LabActivity;
  /** The step's place among the activity's, from 1. */
  number: number;
  summary: StepSummary | undefined;
  answers: CountedAnswer[];
  /** The instructor's key to it, or empty. */
  answerKey: string;
}) {
  const step = activity.steps[number - 1];
  const { question } = step;
  const rows = question.kind === "task" ? rowsOf(answers) : [];
  const boxed = rows.some((row) => row.boxes.length > 0);
  const drawing = boxed ? drawingOf(lab, step) : null;
  const [active, setActive] = useState<number | null>(null);

  // A step that counts for itself says what the answer shows with the student's own numbers,
  // so the key speaks for it.
  const explain = typeof step.explain === "string" ? step.explain : answerKey;
  const written = question.kind === "text";

  return (
    <Card asChild flush>
      <article>
        {drawing && <BoxPlot drawing={drawing} rows={rows} active={active} />}
        <CardBody size="lg">
          <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
            <CardTitle
              size="lg"
              className="max-w-[68ch] flex-1 basis-80"
              text={question.kind !== "look" && question.ask}
            >
              {step.title}
            </CardTitle>
            <Button asChild size="sm">
              <PageAnchor link={stepLink(lab, activity, number - 1)} target="_blank">
                <ExternalLinkIcon />
                Open this step
              </PageAnchor>
            </Button>
          </header>
          {!summary || summary.answered === 0 ? (
            <p className="border-t pt-5 text-muted-foreground">Nobody has answered it yet.</p>
          ) : (
            <>
              {!written && <Facts columns={3} facts={figures(question, summary, answers)} />}
              <section className="flex flex-col gap-4 border-t pt-5">
                <Answers
                  question={question}
                  summary={summary}
                  answers={answers}
                  rows={rows}
                  boxed={drawing !== null}
                  active={active}
                  onActive={setActive}
                />
              </section>
            </>
          )}
          {explain && (
            <section className="flex flex-col gap-2 border-t pt-5">
              <GroupLabel>What the answer shows</GroupLabel>
              <p className="max-w-[68ch] text-md leading-relaxed">{explain}</p>
            </section>
          )}
          {written && answerKey && (
            <section className="flex flex-col gap-2 border-t pt-5">
              <GroupLabel>What a full answer says</GroupLabel>
              <p className="max-w-[68ch] text-md leading-relaxed">{answerKey}</p>
            </section>
          )}
        </CardBody>
      </article>
    </Card>
  );
}

type Question = LabStep["question"];

/** How the class did on it, in three figures. */
function figures(question: Question, summary: StepSummary, answers: CountedAnswer[]): Fact[] {
  if (question.kind === "predict") {
    const middle = medianOf(numbersOf(answers));
    const actual = actualOf(answers);
    const text = (value: number | null) =>
      value === null ? "—" : withUnit(rounded(value), question.unit);
    return [
      { label: "Middle guess", value: text(middle), source: "Half the class guessed lower" },
      { label: "The data", value: text(actual), source: "What the page showed them after" },
      { label: "Answered", value: summary.answered },
    ];
  }
  const { right_first, right_in_the_end, marked, answered, typical_tries } = summary;
  return [
    {
      label: "Right first try",
      value: percent(right_first, marked),
      source: `${right_first} of ${marked}`,
    },
    { label: "Right in the end", value: `${right_in_the_end} of ${answered}` },
    {
      label: "Typical tries",
      value: typical_tries,
      source: "Half the class took this many or fewer",
    },
  ];
}

function Answers({
  question,
  summary,
  answers,
  rows,
  boxed,
  active,
  onActive,
}: {
  question: Question;
  summary: StepSummary;
  answers: CountedAnswer[];
  /** A task's answers, by kind. */
  rows: AnswerRow[];
  /** Whether they're drawn over the diagram. */
  boxed: boolean;
  active: number | null;
  onActive: (row: number | null) => void;
}) {
  const total = summary.answered;
  const listed = totalOf(answers);
  // The API lists only so many different answers: the commonest of a very large class's.
  const rest = listed < total && (
    <p className={FINE_PRINT}>And {count(total - listed, "other answer")}, each given by few.</p>
  );
  switch (question.kind) {
    case "look":
      return null;
    case "choice":
      return (
        <>
          <GroupLabel>First answers</GroupLabel>
          <AnswerBars rows={optionRows(question, answers)} total={total} />
        </>
      );
    case "number": {
      const actual = actualOf(answers);
      const within = `within ${Math.round(question.tolerance * 100)}%`;
      const together =
        actual !== null && oneActual(answers)
          ? `Right: ${within} of ${withUnit(rounded(actual), question.unit)}`
          : `Right: ${within} of what the page gives`;
      return (
        <>
          <GroupLabel>First answers</GroupLabel>
          <AnswerBars rows={rowsOf(answers, together)} total={total} />
          {rest}
        </>
      );
    }
    case "predict": {
      const actual = actualOf(answers);
      const bars = histogram(numbersOf(answers), { unit: question.unit, actual });
      if (!bars) return null;
      return (
        <>
          <GroupLabel>Guesses ({question.unit === "%" ? "percent" : question.unit})</GroupLabel>
          <Guesses
            of={bars}
            unit={question.unit}
            actual={
              actual === null
                ? null
                : { value: actual, text: withUnit(rounded(actual), question.unit) }
            }
          />
          {rest}
        </>
      );
    }
    case "task":
      return (
        <>
          <GroupLabel>{boxed ? "First boxes" : "First tries"}</GroupLabel>
          {boxed ? (
            <BoxRows rows={rows} active={active} onActive={onActive} />
          ) : (
            <AnswerBars rows={rows} total={total} />
          )}
          {rest}
        </>
      );
    case "text":
      return (
        <>
          <GroupLabel>{count(total, "written answer")}, in no order</GroupLabel>
          <WrittenAnswers answers={answers} />
          {rest}
        </>
      );
  }
}

/** The kinds of box drawn, each with its line. Pointing at one brings its boxes forward. */
function BoxRows({
  rows,
  active,
  onActive,
}: {
  rows: AnswerRow[];
  active: number | null;
  onActive: (row: number | null) => void;
}) {
  const looks = boxLooks(rows);
  /** The kind kept forward by a click, which pointing at another only covers for a while. */
  const [kept, setKept] = useState<number | null>(null);
  return (
    <ul className="-mx-2 flex flex-col gap-0.5">
      {rows.map((row, i) => (
        <li key={`${row.right} ${row.label}`}>
          <button
            type="button"
            aria-pressed={kept === i}
            className={cn(ROW_BUTTON, "min-h-10.5 text-md", active === i && "bg-muted")}
            onMouseEnter={() => onActive(i)}
            onMouseLeave={() => onActive(kept)}
            onFocus={() => onActive(i)}
            onBlur={() => onActive(kept)}
            onClick={() => {
              const next = kept === i ? null : i;
              setKept(next);
              onActive(next);
            }}
          >
            <span className="flex min-w-0 items-center gap-3">
              <svg aria-hidden="true" width={22} height={16} className="shrink-0">
                <rect
                  x={1}
                  y={1}
                  width={20}
                  height={14}
                  rx={2}
                  fill="none"
                  strokeWidth={1.75}
                  stroke={looks[i].color}
                  strokeDasharray={looks[i].dash}
                />
              </svg>
              <span className="min-w-0 wrap-break-word">
                {row.right && <span className="sr-only">Right: </span>}
                <span className={cn(row.right && "font-semibold")}>{row.label}</span>
              </span>
            </span>
            <span className="font-semibold tabular-nums">{row.count}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function WrittenAnswers({ answers }: { answers: CountedAnswer[] }) {
  const { shown, more } = useShortened(answers, 12);
  return (
    <div className="flex flex-col gap-4">
      <ul className="flex max-w-[76ch] flex-col divide-y">
        {shown.map((answer, i) => (
          <li key={i} className="py-3.5 first:pt-0 last:pb-0">
            <p className="text-md leading-relaxed wrap-break-word whitespace-pre-wrap">
              {answer.answer}
            </p>
            {answer.count > 1 && <p className={FINE_PRINT}>Written by {answer.count}</p>}
          </li>
        ))}
      </ul>
      {more}
    </div>
  );
}
