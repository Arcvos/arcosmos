// The questions of an assignment, beside the one being read: each with how its class did.
import { Link } from "@tanstack/react-router";
import type { AssignmentResults, StepSummary } from "api/rpc";
import { cn } from "cn";
import { rounded } from "#/components/labs/engine";
import { Facts, FINE_PRINT } from "#/components/ui/facts";
import { Card, CardBody } from "#/components/ui/card";
import { ROW_BUTTON } from "#/components/ui/looks";
import type { LabActivity } from "#/lib/labs";
import { count, percent, timeText, withUnit } from "./format";
import { questionsOf } from "./insight";
import { medianOf, numbersOf } from "./tally";

type LabStep = LabActivity["steps"][number];

const KINDS = {
  choice: "Choice",
  predict: "Prediction",
  number: "Number",
  task: "Task",
  text: "Written",
  look: "",
} as const;

/** What a question's row says under its title, and whether most missed it. */
function standing(step: LabStep, summary: StepSummary | undefined, results: AssignmentResults) {
  const { question } = step;
  const kind = KINDS[question.kind];
  if (!summary || summary.answered === 0) return { text: `${kind}, no answers yet`, low: false };
  if (question.kind === "text") {
    return { text: count(summary.answered, "written answer"), low: false };
  }
  if (question.kind === "predict") {
    const middle = medianOf(numbersOf(results.answers[step.id] ?? []));
    return {
      text:
        middle === null
          ? `${kind}, ${count(summary.answered, "guess", "guesses")}`
          : `${kind}, middle guess ${withUnit(rounded(middle), question.unit)}`,
      low: false,
    };
  }
  return {
    text: `${kind}, ${percent(summary.right_first, summary.marked)} right first try`,
    low: summary.right_first * 2 < summary.marked,
  };
}

export function QuestionList({
  results,
  activity,
  current,
  onOpen,
}: {
  results: AssignmentResults;
  activity: LabActivity;
  /** The number of the step being read. */
  current: number;
  onOpen: () => void;
}) {
  const { assignment } = results;
  const { opened, finished, typical_seconds } = assignment;
  return (
    <Card flush>
      <CardBody>
        <Facts
          columns={3}
          facts={[
            { label: "Opened", value: opened, source: "Students who have started the lab" },
            { label: "Finished", value: finished, source: "Students who answered every question" },
            {
              label: "Typical time",
              value: typical_seconds === null ? "—" : timeText(typical_seconds),
              source: "Half of those who finished took less, from opening it to the last answer",
            },
          ]}
        />
      </CardBody>
      <nav aria-label="Questions" className="border-y p-2">
        <ol className="flex flex-col gap-0.5">
          {questionsOf(activity).map(({ step, number }) => {
            const summary = assignment.steps.find((s) => s.step === step.id);
            const { text, low } = standing(step, summary, results);
            return (
              <li key={step.id}>
                <Link
                  to="/classroom/assignments/$id"
                  params={{ id: assignment.id }}
                  search={{ q: number }}
                  replace
                  resetScroll={false}
                  onClick={onOpen}
                  aria-current={number === current ? "true" : undefined}
                  className={cn(ROW_BUTTON, "items-start justify-start px-3 py-2.5")}
                >
                  <span className="w-4 shrink-0 text-sm leading-[1.375rem] text-muted-foreground tabular-nums">
                    {number}
                  </span>
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-md font-semibold">{step.title}</span>
                    <span className={cn("text-xs", low ? "text-warm" : "text-muted-foreground")}>
                      {text}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ol>
      </nav>
      <p className={cn(FINE_PRINT, "px-5 py-4")}>
        {results.class.names
          ? "There are no names on this page, so you can show it to the class. They're under Students."
          : "Answers carry no names. For a grade, students hand in the report they print at the end."}
      </p>
    </Card>
  );
}
