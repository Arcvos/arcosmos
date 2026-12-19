import { useRef, useState } from "react";
import { Link, createFileRoute, notFound, redirect } from "@tanstack/react-router";
import { KeyRoundIcon, LoaderCircleIcon } from "lucide-react";
import {
  AssignmentMenu,
  AssignmentPanel,
  type AssignmentChange,
} from "#/components/classroom/AssignmentMenu";
import { BackLink, ClassroomPage, useFreshResults } from "#/components/classroom/ClassroomPage";
import { CopyLink } from "#/components/classroom/CopyLink";
import { classLine, dayText } from "#/components/classroom/format";
import { assignedActivity, mostMissed, questionsOf } from "#/components/classroom/insight";
import { QuestionCard } from "#/components/classroom/QuestionCard";
import { QuestionList } from "#/components/classroom/QuestionList";
import { useKey } from "#/components/classroom/useKey";
import { ContentPage, PageHeading } from "#/components/layout/ContentPage";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Message } from "#/components/ui/message";
import { pageHead } from "#/lib/site";
import { getResults, type Results } from "#/server/classroom";

// An assignment's results: its questions with how the class did on each, and every answer to
// the one being read (`q`, its step's number), which opens on the one most missed. Read again
// as it's watched, so a class can answer while its professor looks on.
export const Route = createFileRoute("/_classroom/classroom/assignments/$id")({
  validateSearch: (search: Record<string, unknown>): { q?: number } => ({
    q: Number.isInteger(search.q) ? (search.q as number) : undefined,
  }),
  loader: async ({ params, location }) => {
    const answer = await getResults({ data: { id: params.id } });
    if (!answer.error) return { results: answer.data, error: null };
    const { code, message } = answer.error;
    if (code === "sign_in_required") {
      throw redirect({ to: "/sign-in", search: { redirect: location.href } });
    }
    if (code === "not_found" || code === "invalid_request") throw notFound();
    return { results: null, error: message };
  },
  head: ({ loaderData }) => {
    const { assignment } = loaderData?.results ?? {};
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

const BACK = <BackLink to="/classroom" label="Classes" />;

function NoAssignment() {
  return (
    // A page that isn't there keeps the site's header, so it has none of the dashboard's.
    <ContentPage>
      <PageHeading eyebrow={BACK} title="There's no such assignment">
        <p>It may have been deleted, or it belongs to another account.</p>
      </PageHeading>
    </ContentPage>
  );
}

function ResultsPage() {
  const { results, error } = Route.useLoaderData();
  if (!results) {
    return (
      <ClassroomPage current="Classes">
        <PageHeading eyebrow={BACK} title="Results" />
        <Message tone="error" title="The results didn't load">
          <p>{error} Reload the page to try again.</p>
        </Message>
      </ClassroomPage>
    );
  }
  // Kept apart by assignment, so a panel open on one isn't open on the next.
  return <ResultsOf key={results.assignment.id} results={results} />;
}

function ResultsOf({ results }: { results: Results }) {
  useFreshResults();
  const { q } = Route.useSearch();
  const { assignment } = results;
  const found = assignedActivity(assignment);
  const [change, setChange] = useState<AssignmentChange | null>(null);
  const key = useKey(`/classroom/assignments/${assignment.id}`);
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

  return (
    <ClassroomPage current="Classes" assign>
      <PageHeading
        eyebrow={BACK}
        title={found?.activity.title ?? assignment.activity}
        action={
          // Tighter on a phone, where the three share a row.
          <div className="flex flex-wrap items-center gap-2 max-sm:[&_button]:px-3">
            <CopyLink code={assignment.code} words />
            {found && (
              <Button
                size="lg"
                disabled={key.busy !== null}
                onClick={() => void key.open(found.lab, found.activity.id)}
              >
                {key.busy ? <LoaderCircleIcon className="animate-spin" /> : <KeyRoundIcon />}
                Answer key
              </Button>
            )}
            <AssignmentMenu closed={assignment.closed_at !== null} onChoose={setChange} />
          </div>
        }
      >
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {classLine(results.class)}.{" "}
          {assignment.due_on ? `Due ${dayText(assignment.due_on)}.` : "No due date."}
          {assignment.closed_at && <Badge variant="outline">Closed</Badge>}
        </p>
      </PageHeading>
      {key.problem && (
        <Message tone="error" title="The key didn't open">
          <p>{key.problem.message}</p>
        </Message>
      )}
      {change && (
        <AssignmentPanel
          key={change}
          change={change}
          assignment={assignment}
          onDone={() => setChange(null)}
        />
      )}
      {found && number !== undefined ? (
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
      ) : (
        <Message title="This activity is no longer offered">
          <p>
            Its questions can't be shown, so neither can what the class answered.{" "}
            {assignment.finished} of the {assignment.opened} students who opened it finished.
          </p>
          <Button asChild>
            <Link to="/classroom/labs">See the labs</Link>
          </Button>
        </Message>
      )}
    </ClassroomPage>
  );
}
