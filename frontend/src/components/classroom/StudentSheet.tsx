// One student's answers to an activity, question by question: what they thought at first, where
// they got to, and for a guess, what the data gave.
import type { StudentAnswer } from "api/rpc";
import { rounded } from "#/components/labs/engine";
import { Badge } from "#/components/ui/badge";
import { Card } from "#/components/ui/card";
import { withUnit } from "./format";
import type { questionsOf } from "./insight";
import { answerText, dataOf } from "./tally";

type Question = ReturnType<typeof questionsOf>[number]["step"]["question"];

/** An answer by the kind the lab gave it, "Boxed the giants", else as given. */
const said = (of: StudentAnswer["first"]) => dataOf(of).group ?? answerText(of);

/** How it went, in a word or two: a kind of question that isn't marked says which. */
function Standing({ question, answer }: { question: Question; answer: StudentAnswer }) {
  if (question.kind === "predict") return <Badge variant="outline">Prediction</Badge>;
  if (question.kind === "text") return <Badge variant="outline">Written</Badge>;
  if (answer.last.verdict !== "correct") return <Badge variant="warn">Not right yet</Badge>;
  return answer.tries === 1 ? (
    <Badge variant="main">Right first try</Badge>
  ) : (
    <Badge>Right on try {answer.tries}</Badge>
  );
}

/** An answer's parts side by side, each under its name: "First try", "In the end". */
function Parts({ parts }: { parts: [label: string, value: string][] }) {
  return (
    <dl className="flex min-w-0 flex-wrap gap-x-9 gap-y-2.5">
      {parts.map(([label, value]) => (
        <div key={label} className="flex min-w-0 flex-col gap-0.5">
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="text-md font-semibold wrap-anywhere tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Given({ question, answer }: { question: Question; answer: StudentAnswer }) {
  const { first, last, tries } = answer;
  if (question.kind === "text") {
    return (
      <p className="text-md leading-relaxed wrap-anywhere whitespace-pre-wrap">{last.answer}</p>
    );
  }
  if (question.kind === "predict") {
    const { actual } = dataOf(first);
    const data = actual === undefined ? [] : [withUnit(rounded(actual), question.unit)];
    return (
      <Parts
        parts={[
          ["Predicted", answerText(first)],
          ...data.map((text): [string, string] => ["The data", text]),
        ]}
      />
    );
  }
  if (tries === 1) return <p className="text-md font-semibold wrap-anywhere">{said(last)}</p>;
  return (
    <Parts
      parts={[
        ["First try", said(first)],
        [last.verdict === "correct" ? "In the end" : "Last try", said(last)],
      ]}
    />
  );
}

export function StudentSheet({
  questions,
  answers,
}: {
  questions: ReturnType<typeof questionsOf>;
  /** By step. */
  answers: Record<string, StudentAnswer>;
}) {
  return (
    <Card asChild flush>
      <ol className="divide-y">
        {questions.map(({ step, number }) => {
          const answer = answers[step.id];
          const { question } = step;
          return (
            <li
              key={step.id}
              className="grid gap-x-9 gap-y-3 px-5 py-5 sm:px-7 md:grid-cols-2 md:py-6"
            >
              <div className="flex min-w-0 gap-3">
                <span className="w-4.5 shrink-0 text-md leading-snug text-muted-foreground tabular-nums">
                  {number}
                </span>
                <div className="flex min-w-0 flex-col gap-1">
                  <h2 className="text-md leading-snug font-semibold">{step.title}</h2>
                  {question.kind !== "look" && (
                    <p className="leading-relaxed text-muted-foreground">{question.ask}</p>
                  )}
                </div>
              </div>
              <div className="flex min-w-0 items-start justify-between gap-5">
                {answer ? (
                  <>
                    <div className="min-w-0 flex-1">
                      <Given question={question} answer={answer} />
                    </div>
                    <Standing question={question} answer={answer} />
                  </>
                ) : (
                  <p className="text-md text-muted-foreground">Not answered</p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
