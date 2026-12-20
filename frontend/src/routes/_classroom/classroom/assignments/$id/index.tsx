import { useRef, useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import {
  AssignmentPage,
  DidNotLoad,
  loaded,
  NoAssignment,
} from "#/components/classroom/AssignmentPage";
import { assignedActivity, mostMissed, questionsOf } from "#/components/classroom/insight";
import { QuestionCard } from "#/components/classroom/QuestionCard";
import { QuestionList } from "#/components/classroom/QuestionList";
import { Button } from "#/components/ui/button";
import { Message } from "#/components/ui/message";
import { pageHead } from "#/lib/site";
import { getResults, type Results } from "#/server/classroom";

// An assignment's results: its questions with how the class did on each, and every answer to
// the one being read (`q`, its step's number), which opens on the one most missed. It never
// shows a name, whatever its class asks for, so it can go on a projector.
export const Route = createFileRoute("/_classroom/classroom/assignments/$id/")({
  validateSearch: (search: Record<string, unknown>): { q?: number } => ({
    q: Number.isInteger(search.q) ? (search.q as number) : undefined,
  }),
  loader: async ({ params, location }) =>
    loaded(await getResults({ data: { id: params.id } }), location.href),
  head: ({ loaderData }) => {
    const { assignment } = loaderData?.data ?? {};
    const title = assignment && assignedActivity(assignment)?.activity.title;
    return pageHead({
      title: `${title ? `Results: ${title}` : "Results"} | Arcosmos`,
      description: "What a class answered.",
      noindex: true,
    });
  },
  component: ResultsPage,
  notFoundComponent: NoAssignment,
});

function ResultsPage() {
  const { data, error } = Route.useLoaderData();
  if (error !== null) return <DidNotLoad title="Results" error={error} />;
  // Kept apart by assignment, so a panel open on one isn't open on the next.
  return (
    <AssignmentPage key={data.assignment.id} of={data} tab="Questions">
      <Questions results={data} />
    </AssignmentPage>
  );
}

function Questions({ results }: { results: Results }) {
  const { q } = Route.useSearch();
  const { assignment } = results;
  const found = assignedActivity(assignment);
  const card = useRef<HTMLDivElement>(null);
  const questions = found ? questionsOf(found.activity) : [];
  // The question it opens on stays open, though the one most missed may change as a class answers.
  const [first] = useState(() => mostMissed(assignment)?.number ?? questions[0]?.number);
  const number = questions.some((question) => question.number === q) ? q! : first;

  /** On a phone the question is under the list, so opening one goes down to it. */
  function showCard() {
    const top = card.current?.getBoundingClientRect().top ?? 0;
    if (top > window.innerHeight / 2) card.current?.scrollIntoView({ behavior: "smooth" });
  }

  if (!found || number === undefined) {
    return (
      <Message title="This activity is no longer offered">
        <p>
          Its questions can't be shown, so neither can what the class answered.{" "}
          {assignment.finished} of the {assignment.opened} students who opened it finished.
        </p>
        <Button asChild>
          <Link to="/classroom/labs">See the labs</Link>
        </Button>
      </Message>
    );
  }
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[20rem_minmax(0,1fr)]">
      <QuestionList
        results={results}
        activity={found.activity}
        current={number}
        onOpen={showCard}
      />
      <div ref={card} className="min-w-0 scroll-mt-5">
        <QuestionCard
          key={number}
          lab={found.lab}
          activity={found.activity}
          number={number}
          summary={assignment.steps.find((s) => s.step === found.activity.steps[number - 1].id)}
          answers={results.answers[found.activity.steps[number - 1].id] ?? []}
          answerKey={results.keys[found.activity.steps[number - 1].id] ?? ""}
        />
      </div>
    </div>
  );
}
