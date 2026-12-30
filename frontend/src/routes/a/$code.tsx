import { useEffect, useState } from "react";
import { Link, createFileRoute, notFound, useNavigate, useRouter } from "@tanstack/react-router";
import { ArrowRightIcon, LoaderCircleIcon, RotateCcwIcon, TrashIcon } from "lucide-react";
import type { StudentLink } from "api/rpc";
import { Cover, CoverHeading } from "#/components/classroom/Cover";
import { ConfirmDelete } from "#/components/classroom/forms";
import { NameForm } from "#/components/classroom/NameForm";
import { classLine, count, dayText } from "#/components/classroom/format";
import { assignedActivity, questionsOf } from "#/components/classroom/insight";
import { settled } from "#/components/labs/engine";
import {
  EMPTY,
  KEEP_DAYS,
  forgetOld,
  forgetSaved,
  fullName,
  moveSaved,
  nextUnsent,
  readSaved,
  runKey,
  writeSaved,
  type Saved,
  type StudentName,
} from "#/components/labs/saved";
import { ContentPage, PageHeading } from "#/components/layout/ContentPage";
import { Button } from "#/components/ui/button";
import { FINE_PRINT, GroupLabel } from "#/components/ui/facts";
import { LINK } from "#/components/ui/looks";
import { Message } from "#/components/ui/message";
import { codeOf, writtenCode } from "#/lib/assignment-codes";
import { stepLink } from "#/lib/labs";
import { pageHead } from "#/lib/site";
import { openLink, startSitting } from "#/server/classroom";

// The page a professor's link opens: the lab a class was assigned, what it asks of a student,
// and what their professor sees of it. Starting makes a sitting, an id only this browser
// keeps, which their answers are sent under (lib/assignment-codes.ts, labs/saved.ts). Where the
// class asks for names, the student types theirs to start, and has nothing to hand in.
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
      <ContentPage width="text">
        <PageHeading title="The lab didn't load">
          <p>{error} Reload the page to try again.</p>
        </PageHeading>
      </ContentPage>
    );
  }
  return <Start link={link} />;
}

function Start({ link }: { link: StudentLink }) {
  const navigate = useNavigate();
  const router = useRouter();
  const { lab, activity } = assignedActivity(link)!;
  const questions = questionsOf(activity);
  const code = writtenCode(link.code);
  const key = runKey(`${lab.id}/${activity.id}`, code);

  // What this tab, or the browser, has of the lab already, read once the page is the browser's.
  const [saved, setSaved] = useState<Saved>(EMPTY);
  useEffect(() => {
    forgetOld();
    let run = readSaved(key);
    if (run.name && !link.names) {
      // The class has stopped asking, which deleted the names it had. This student's answers
      // are anonymous now, and they hand in the report like anyone else's.
      const { name: _, ...rest } = run;
      run = rest;
      writeSaved(key, run);
    }
    setSaved(moveSaved(key, run, link.finish_later));
  }, [key, link.names, link.finish_later]);
  const answered = questions.filter(({ step }) => settled(saved.outcomes[step.id])).length;
  const under = Boolean(saved.sitting);
  const finished = under && answered === questions.length;
  /** Someone else is typing their name, over a run this tab has. It's kept until they start. */
  const [anew, setAnew] = useState(false);
  /** Asking once more before the run leaves this browser. */
  const [removing, setRemoving] = useState(false);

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

  async function start(name: StudentName | null) {
    setBusy(true);
    setProblem(null);
    try {
      const sitting = await startSitting({ data: { code: link.code, name } });
      if (sitting.error) {
        setProblem(sitting.error.message);
        // The professor has closed the lab or begun to ask for names since the page was opened.
        if (sitting.error.code !== "limit_reached") await router.invalidate();
        return;
      }
      writeSaved(key, {
        student: name ? fullName(name) : "",
        outcomes: {},
        sitting: sitting.data.id,
        // Only a name the class has: it may have stopped asking since the page was opened.
        ...(name && sitting.data.named && { name }),
        sent: {},
        ...(sitting.data.finish_later && { kept: true }),
      });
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
      <p className="text-md leading-relaxed text-foreground/85">{activity.summary}</p>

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
      ) : under && !anew ? (
        <>
          {finished && saved.name && <Done link={link} saved={saved} name={saved.name} />}
          <div className="flex flex-col gap-2.5">
            <Button
              variant={finished && saved.name ? "plain" : "main"}
              size="lg"
              className="w-full"
              onClick={() => open(saved)}
            >
              {finished ? "Open your report" : "Continue the lab"}
              {!(finished && saved.name) && <ArrowRightIcon />}
            </Button>
            <p className={FINE_PRINT}>
              {!finished
                ? saved.kept
                  ? `You've answered ${answered} of ${questions.length}. Your work stays in this browser for ${KEEP_DAYS} days.`
                  : `You've answered ${answered} of ${questions.length} in this tab. Keep it open until you've finished: closing it loses your place.`
                : saved.name
                  ? "Every question with your answer, to print or keep for studying."
                  : "You've answered every question. Print the report and hand it in."}
            </p>
            {!link.closed && (
              <Button
                variant="quiet"
                size="sm"
                // A long name takes a second line.
                className="h-auto min-h-9 max-w-full self-start text-left wrap-anywhere"
                disabled={busy}
                onClick={() => (link.names ? setAnew(true) : void start(null))}
              >
                {busy ? (
                  <LoaderCircleIcon className="animate-spin" />
                ) : (
                  !saved.name && <RotateCcwIcon />
                )}
                {saved.name
                  ? `Not ${fullName(saved.name)}? Start the lab yourself`
                  : "Start again as a new student"}
              </Button>
            )}
            {saved.kept && !removing && (
              <Button
                variant="quiet"
                size="sm"
                className="self-start"
                onClick={() => setRemoving(true)}
              >
                <TrashIcon />
                Remove your work from this computer
              </Button>
            )}
          </div>
          {removing && (
            <ConfirmDelete
              inset
              title="Remove your work from this computer?"
              label="Remove it"
              busy={false}
              problem={null}
              onDelete={() => {
                forgetSaved(key);
                setSaved(EMPTY);
                setRemoving(false);
              }}
              onCancel={() => setRemoving(false)}
            >
              {nextUnsent(saved)
                ? "Some of your answers haven't reached your professor yet, and they would be lost. Open the lab first and leave it open until they have."
                : "You won't be able to carry on from here or print this report again. Your professor keeps the answers they have."}
            </ConfirmDelete>
          )}
        </>
      ) : link.names ? (
        <NameForm
          autoFocus={anew}
          busy={busy}
          onStart={(name) => void start(name)}
          onCancel={anew ? () => setAnew(false) : undefined}
        />
      ) : (
        <Button
          variant="main"
          size="lg"
          className="w-full"
          disabled={busy}
          onClick={() => void start(null)}
        >
          Start the lab
          {busy ? <LoaderCircleIcon className="animate-spin" /> : <ArrowRightIcon />}
        </Button>
      )}
      {!link.closed && (!under || anew) && (
        <p className={FINE_PRINT}>
          {link.finish_later
            ? `You can stop and come back: your work stays in this browser for ${KEEP_DAYS} days. On a shared computer, come back to this page to remove it when you're done.`
            : "Do the lab in one go: closing its tab loses your place."}
        </p>
      )}
      {problem && (
        <Message inset tone="error" title="The lab didn't start">
          <p>{problem}</p>
        </Message>
      )}

      {(under || !link.closed) && (
        <div className="flex flex-col gap-1 border-t pt-5">
          <GroupLabel>What your professor sees</GroupLabel>
          <p className="leading-relaxed text-muted-foreground">
            {(under && !anew ? saved.name : link.names)
              ? `Your name, when you ${finished && !anew ? "finished" : "finish"}, and your answers to every question, first tries included. Arcosmos uses your name for nothing else and deletes it after six months.`
              : "Your answers join the class's results without your name. To get credit, print the report at the end and hand it in."}
          </p>
        </div>
      )}
      <p className={FINE_PRINT}>
        Using a keyboard, a screen reader or zoom?{" "}
        <Link to="/accessibility" className={LINK}>
          How the labs work with each
        </Link>
      </p>
    </Cover>
  );
}

/** What a student whose professor has their name is told once they've finished. */
function Done({ link, saved, name }: { link: StudentLink; saved: Saved; name: StudentName }) {
  // Answers are sent from the lab's own pages, so one that didn't arrive waits for those.
  const waiting = nextUnsent(saved) !== null;
  return (
    <Message inset tone={waiting ? "info" : "done"} title={`You're done, ${name.first}`}>
      <p>
        {!waiting
          ? `${link.instructor} has your name and your answers. There's nothing to hand in.`
          : link.closed
            ? `The lab closed before all of your answers reached ${link.instructor}. Your report has them: print it, and hand it in.`
            : `Some of your answers haven't reached ${link.instructor} yet. Open your report, and keep it open until it says they have.`}
      </p>
    </Message>
  );
}
