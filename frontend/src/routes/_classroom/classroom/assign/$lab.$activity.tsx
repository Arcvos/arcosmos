import { useId, useState } from "react";
import { Link, createFileRoute, redirect } from "@tanstack/react-router";
import { CheckIcon, EyeIcon, LoaderCircleIcon } from "lucide-react";
import { cn } from "cn";
import { useCopy } from "#/components/apps/CopyButton";
import { ClassFields, classInput, NO_CLASS } from "#/components/classroom/ClassFields";
import { BackLink, useClasses } from "#/components/classroom/ClassroomPage";
import { Cover, CoverHeading } from "#/components/classroom/Cover";
import { classLine, count } from "#/components/classroom/format";
import { questionsOf } from "#/components/classroom/insight";
import { useAction } from "#/components/classroom/useAction";
import { PageAnchor } from "#/components/labs/LabStep";
import { Button } from "#/components/ui/button";
import { FINE_PRINT } from "#/components/ui/facts";
import { Field, Input } from "#/components/ui/input";
import { FIELD } from "#/components/ui/looks";
import { studentLink } from "#/lib/assignment-codes";
import { activityOf, labOf, stepLink, type Lab, type LabActivity } from "#/lib/labs";
import { pageHead } from "#/lib/site";
import { assignActivity, createClass } from "#/server/classroom";

// Assigning an activity: to which class, by when, and then the link to send them. The class
// it was opened from is chosen already (`class`, its id).
export const Route = createFileRoute("/_classroom/classroom/assign/$lab/$activity")({
  validateSearch: (search: Record<string, unknown>): { class?: string } => ({
    class: typeof search.class === "string" ? search.class : undefined,
  }),
  beforeLoad: ({ params }) => {
    const lab = labOf(params.lab);
    if (!lab || !activityOf(lab, params.activity)) throw redirect({ to: "/classroom/labs" });
  },
  head: ({ params }) => {
    const lab = labOf(params.lab);
    const activity = lab && activityOf(lab, params.activity);
    return pageHead({
      title: `Assign “${activity?.title ?? "a lab"}” | Arcosmos`,
      description: "Make a student link for a class.",
      noindex: true,
    });
  },
  component: AssignPage,
});

function AssignPage() {
  const params = Route.useParams();
  const lab = labOf(params.lab);
  const activity = lab && activityOf(lab, params.activity);
  const [made, setMade] = useState<Made | null>(null);
  if (!lab || !activity) return null;
  return (
    <Cover image={lab.image} side="left">
      {made ? (
        <LinkReady made={made} activity={activity} />
      ) : (
        <AssignForm lab={lab} activity={activity} onMade={setMade} />
      )}
    </Cover>
  );
}

/** An assignment just made: its link's code, and the class it's for. */
interface Made {
  code: string;
  for: string;
}

/** The choice of a class that isn't there yet. */
const NEW = "new";

function AssignForm({
  lab,
  activity,
  onMade,
}: {
  lab: Lab;
  activity: LabActivity;
  onMade: (made: Made) => void;
}) {
  const classes = useClasses();
  const { class: from } = Route.useSearch();
  const id = useId();
  const [chosen, setChosen] = useState(
    () => (classes.find((c) => c.id === from) ?? classes[0])?.id ?? NEW,
  );
  const [text, setText] = useState(NO_CLASS);
  const [dueOn, setDueOn] = useState("");
  const { busy, problem, run } = useAction();

  async function submit() {
    const existing = classes.find((c) => c.id === chosen);
    const into = existing ?? classInput(text);
    let classId = existing?.id;
    if (!classId) {
      const created = await run(() => createClass({ data: into }));
      if (!created) return;
      // It's a class now, so trying again after a failure below doesn't make another.
      classId = created.id;
      setChosen(created.id);
    }
    const data = { classId, lab: lab.id, activity: activity.id, dueOn: dueOn || null };
    const assigned = await run(() => assignActivity({ data }));
    if (assigned) onMade({ code: assigned.code, for: classLine(into) });
  }

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <BackLink to="/classroom/labs" label="Labs" />
      <CoverHeading
        title={activity.title}
        facts={`${lab.short}, about ${activity.minutes} minutes, ${count(questionsOf(activity).length, "question")}`}
      />
      {classes.length > 0 && (
        <Field id={`${id}-class`} label="Assign to">
          <select
            id={`${id}-class`}
            value={chosen}
            onChange={(event) => setChosen(event.target.value)}
            className={cn(FIELD, "h-11 cursor-pointer bg-control")}
          >
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {classLine(c)}
              </option>
            ))}
            <option value={NEW}>A new class…</option>
          </select>
          <p className={FINE_PRINT}>
            Each class gets a link of its own, so its results stay apart.
          </p>
        </Field>
      )}
      {chosen === NEW && <ClassFields value={text} onChange={setText} />}
      <Field id={`${id}-due`} label="Due date (optional)">
        <Input
          id={`${id}-due`}
          type="date"
          value={dueOn}
          onChange={(event) => setDueOn(event.target.value)}
        />
        <p className={FINE_PRINT}>
          Students see it when they open the lab. Late answers still count.
        </p>
      </Field>
      <div className="flex flex-col gap-2.5">
        <Button
          type="submit"
          variant="main"
          size="lg"
          disabled={busy || (chosen === NEW && !text.name.trim())}
        >
          {busy && <LoaderCircleIcon className="animate-spin" />}
          Create student link
        </Button>
        <Button asChild size="lg">
          <PageAnchor link={stepLink(lab, activity, 0)} target="_blank">
            <EyeIcon />
            Preview as a student
          </PageAnchor>
        </Button>
        {problem && (
          <p role="alert" className="text-sm text-destructive">
            {problem}
          </p>
        )}
      </div>
    </form>
  );
}

function LinkReady({ made, activity }: { made: Made; activity: LabActivity }) {
  const id = useId();
  const { copied, copy } = useCopy();
  const link = studentLink(window.location.origin, made.code);
  return (
    <>
      <BackLink to="/classroom" label="Classes" />
      <CoverHeading title="Your link is ready" facts={`${activity.title}, for ${made.for}`} />
      <Field id={`${id}-link`} label="Student link">
        <div className="flex gap-2">
          <Input
            id={`${id}-link`}
            readOnly
            value={link.replace(/^https?:\/\//, "")}
            onFocus={(event) => event.target.select()}
          />
          <Button variant="main" size="lg" onClick={() => void copy(link)}>
            {copied && <CheckIcon />}
            {copied ? "Copied" : "Copy"}
          </Button>
        </div>
        <p className={FINE_PRINT}>Paste it into Canvas, Blackboard, an email or your syllabus.</p>
      </Field>
      <div className="border-t pt-5">
        <ul className="flex list-disc flex-col gap-2 pl-4.5 text-sm marker:text-muted-foreground">
          <li>Students open it and start. They need no account.</li>
          <li>Their answers show up in your results as they go, without names.</li>
          <li>At the end they print a report, which they can hand in for a grade.</li>
        </ul>
      </div>
      <Button asChild size="lg">
        <Link to="/classroom">Back to your classes</Link>
      </Button>
    </>
  );
}
