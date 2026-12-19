import { useEffect, useState } from "react";
import { Link, createFileRoute, notFound, useNavigate } from "@tanstack/react-router";
import { ArrowRightIcon, LoaderCircleIcon, RotateCcwIcon } from "lucide-react";
import { Cover, CoverHeading } from "#/components/classroom/Cover";
import { classLine, count, dayText } from "#/components/classroom/format";
import { assignedActivity, questionsOf } from "#/components/classroom/insight";
import { settled } from "#/components/labs/engine";
import { EMPTY, readSaved, runKey, writeSaved, type Saved } from "#/components/labs/saved";
import { ContentPage, PageHeading } from "#/components/layout/ContentPage";
import { Button } from "#/components/ui/button";
import { GroupLabel } from "#/components/ui/facts";
import { LINK } from "#/components/ui/looks";
import { Message } from "#/components/ui/message";
import { codeOf, writtenCode } from "#/lib/assignment-codes";
import { stepLink } from "#/lib/labs";
import { pageHead } from "#/lib/site";
import { openLink, startSitting } from "#/server/classroom";

// The page a professor's link opens: the lab a class was assigned, what it asks of a student,
// and what their professor sees of it. Starting makes a sitting, an id only this browser
// keeps, which their answers are sent under (lib/assignment-codes.ts, labs/saved.ts).
export const Route = createFileRoute("/a/$code")({
  staticData: { siteChrome: false },
  loader: async ({ params }) => {
    const code = codeOf(params.code);
    if (!code) throw notFound();
    const answer = await openLink({ data: { code } });
    if (answer.error) {
      if (answer.error.code === "not_found") throw notFound();
      return { error: answer.error.message };
    }
    // A lab this copy of the site no longer has.
    if (!assignedActivity(answer.data)) throw notFound();
    return { link: answer.data };
  },
  head: ({ loaderData }) => {
    const found = loaderData?.link && assignedActivity(loaderData.link);
    return pageHead({
      title: `${found ? found.activity.title : "Lab"} | Arcosmos`,
      description: found ? found.activity.summary : "A lab assigned to a class.",
      noindex: true,
    });
  },
  component: StartPage,
  notFoundComponent: NoSuchLink,
});

function NoSuchLink() {
  return (
    <ContentPage width="text">
      <PageHeading title="There's no lab at this link">
        <p>
          Check the address against the one your professor gave you: a letter may be missing. If
          it's the same, ask them for a new link, since this one may have been deleted.
        </p>
      </PageHeading>
    </ContentPage>
  );
}

function StartPage() {
  const { link, error } = Route.useLoaderData();
  if (!link) {
    return (
      <main className="gutter flex min-h-dvh items-center justify-center bg-black">
        <Message tone="error" title="The lab didn't load">
          <p>{error} Reload the page to try again.</p>
        </Message>
      </main>
    );
  }
  return <Start link={link} />;
}

type Loaded = NonNullable<ReturnType<typeof Route.useLoaderData>["link"]>;

function Start({ link }: { link: Loaded }) {
  const navigate = useNavigate();
  const { lab, activity } = assignedActivity(link)!;
  const questions = questionsOf(activity);
  const code = writtenCode(link.code);
  const key = runKey(`${lab.id}/${activity.id}`, code);

  // What this tab has of the lab already, read once the page is the browser's.
  const [saved, setSaved] = useState<Saved>(EMPTY);
  useEffect(() => setSaved(readSaved(key)), [key]);
  const answered = questions.filter(({ step }) => settled(saved.outcomes[step.id])).length;
  const under = Boolean(saved.sitting);
  const finished = under && answered === questions.length;

  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  /** The page to carry on from: the first question without its answer, or the report. */
  function open(from: Saved) {
    const next = questions.find(({ step }) => !settled(from.outcomes[step.id]));
    const at = stepLink(lab, activity, next ? next.number - 1 : activity.steps.length);
    void navigate({
      to: "/labs/$lab/$activity",
      params: { lab: lab.id, activity: activity.id },
      search: { ...at.search, a: code } as never,
    });
  }

  async function start() {
    setBusy(true);
    setProblem(null);
    try {
      const sitting = await startSitting({ data: { code: link.code } });
      if (sitting.error) {
        setProblem(sitting.error.message);
        return;
      }
      const fresh: Saved = { student: "", outcomes: {}, sitting: sitting.data.id, sent: {} };
      writeSaved(key, fresh);
      // The first step as the activity opens it, whichever question comes first.
      const at = stepLink(lab, activity, 0);
      void navigate({
        to: "/labs/$lab/$activity",
        params: { lab: lab.id, activity: activity.id },
        search: { ...at.search, a: code } as never,
      });
    } catch (err) {
      console.error(err);
      setProblem("The lab couldn't be started. Check your connection, and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Cover image={lab.image} side="right">
      <CoverHeading
        over={`${classLine(link.class)}, with ${link.instructor}`}
        title={activity.title}
        facts={
          <>
            About {activity.minutes} minutes, {count(questions.length, "question")}.
            {link.due_on && ` Due ${dayText(link.due_on)}.`}
          </>
        }
      />
      <p className="text-base">{activity.summary}</p>

      {link.closed && !under ? (
        <Message inset title="This lab is closed">
          <p>
            Your professor has stopped taking answers. You can still{" "}
            <Link to="/labs/$lab" params={{ lab: lab.id }} className={LINK}>
              do it on your own
            </Link>
            : it works the same way, and nothing is sent.
          </p>
        </Message>
      ) : under ? (
        <div className="flex flex-col gap-2.5">
          <Button variant="main" size="lg" className="w-full" onClick={() => open(saved)}>
            {finished ? "Open your report" : "Continue the lab"}
            <ArrowRightIcon />
          </Button>
          <p className="text-xs text-muted-foreground">
            {finished
              ? "You've answered every question. Print the report and hand it in."
              : `You've answered ${answered} of ${questions.length} in this tab.`}
          </p>
          {!link.closed && (
            <Button
              variant="quiet"
              size="sm"
              className="self-start"
              disabled={busy}
              onClick={() => void start()}
            >
              {busy ? <LoaderCircleIcon className="animate-spin" /> : <RotateCcwIcon />}
              Start again as a new student
            </Button>
          )}
        </div>
      ) : (
        <Button
          variant="main"
          size="lg"
          className="w-full"
          disabled={busy}
          onClick={() => void start()}
        >
          Start the lab
          {busy ? <LoaderCircleIcon className="animate-spin" /> : <ArrowRightIcon />}
        </Button>
      )}
      {problem && (
        <Message inset tone="error" title="The lab didn't start">
          <p>{problem}</p>
        </Message>
      )}

      {(under || !link.closed) && (
        <div className="flex flex-col gap-1 border-t pt-5">
          <GroupLabel>What your professor sees</GroupLabel>
          <p className="text-sm text-muted-foreground">
            Your answers join the class's results without your name. To get credit, print the report
            at the end and hand it in.
          </p>
        </div>
      )}
    </Cover>
  );
}
