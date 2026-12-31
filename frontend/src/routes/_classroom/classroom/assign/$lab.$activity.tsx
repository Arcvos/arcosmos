import { useId, useState } from "react";
import { Link, createFileRoute, redirect } from "@tanstack/react-router";
import { CheckIcon, EyeIcon, LoaderCircleIcon } from "lucide-react";
import { useCopy } from "#/components/apps/CopyButton";
import { AskForNames, ClassFields, classInput, NO_CLASS } from "#/components/classroom/ClassFields";
import { BackLink, useClasses } from "#/components/classroom/ClassroomPage";
import { Cover, CoverHeading } from "#/components/classroom/Cover";
import { FINISH_LATER, classLine, count } from "#/components/classroom/format";
import { questionsOf } from "#/components/classroom/insight";
import { useAction } from "#/components/classroom/useAction";
import { PageAnchor } from "#/components/labs/LabStep";
import { Button } from "#/components/ui/button";
import { Switch } from "#/components/ui/controls";
import { DatePicker } from "#/components/ui/date-picker";
import { Field, Input, Select } from "#/components/ui/input";
import { Problem } from "#/components/ui/message";
import { List } from "#/components/ui/prose";
import { studentLink } from "#/lib/assignment-codes";
import { activityOf, labOf, stepLink, type Lab, type LabActivity } from "#/lib/labs";
import { pageHead } from "#/lib/site";
import { assignActivity, createClass } from "#/server/classroom";

// Assigning an activity: to which class, by when, and then the link to send them. The class
// it was opened from is chosen already (`class`, its id), and so is a professor's only class.
// With several, they choose: a class is never picked for them.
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
  /** Whether that class's students type their names. */
  names: boolean;
  /** Whether they may stop and carry on another day. */
  finishLater: boolean;
}

/** The choice of a class that isn't there yet. */
const NEW = "new";
/** No class chosen yet. */
const NONE = "";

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
  const [chosen, setChosen] = useState(() => {
    if (classes.length === 0) return NEW;
    if (classes.length === 1) return classes[0].id;
    return classes.find((c) => c.id === from)?.id ?? NONE;
  });
  const [text, setText] = useState(NO_CLASS);
  const [names, setNames] = useState(false);
  const [dueOn, setDueOn] = useState("");
  const [finishLater, setFinishLater] = useState(false);
  const { busy, problem, run } = useAction();
  const existing = classes.find((c) => c.id === chosen);

  async function submit() {
    // The browser asks for a class before this runs (`required`).
    if (chosen === NONE) return;
    const into = existing ?? { ...classInput(text), names };
    let classId = existing?.id;
    if (!classId) {
      const created = await run(() => createClass({ data: into }));
      if (!created) return;
      // It's a class now, so trying again after a failure below doesn't make another.
      classId = created.id;
      setChosen(created.id);
    }
    const data = {
      classId,
      lab: lab.id,
      activity: activity.id,
      dueOn: dueOn || null,
      finishLater,
    };
    const assigned = await run(() => assignActivity({ data }));
    if (assigned) {
      onMade({ code: assigned.code, for: classLine(into), names: into.names, finishLater });
    }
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
        <Field
          id={`${id}-class`}
          label="Assign to one class"
          note={
            existing?.names
              ? "Students in this class type their name to start. Each class gets a link of its own."
              : "Each class gets a link of its own, so its results stay apart."
          }
        >
          <Select
            id={`${id}-class`}
            value={chosen}
            required
            aria-describedby={`${id}-class-note`}
            onChange={(event) => setChosen(event.target.value)}
          >
            <option value={NONE} disabled hidden>
              Choose a class
            </option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {classLine(c)}
              </option>
            ))}
            <option value={NEW}>A new class…</option>
          </Select>
        </Field>
      )}
      {chosen === NEW && (
        <>
          {classes.length === 0 && (
            <p className="leading-relaxed text-muted-foreground">
              You have no classes yet, so this adds your first and assigns the activity to it alone.
              You can add your other classes afterward.
            </p>
          )}
          <ClassFields value={text} onChange={setText} />
          <AskForNames on={names} onChange={setNames} />
        </>
      )}
      <Field
        id={`${id}-due`}
        label="Due date (optional)"
        note="Students see it when they open the lab. Late answers still count."
      >
        <DatePicker
          id={`${id}-due`}
          value={dueOn}
          aria-describedby={`${id}-due-note`}
          onChange={setDueOn}
        />
      </Field>
      <Switch
        on={finishLater}
        onChange={setFinishLater}
        label={FINISH_LATER.label}
        note={FINISH_LATER.note}
      >
        <p>{FINISH_LATER.shared}</p>
      </Switch>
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
        {problem && <Problem>{problem}</Problem>}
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
      <Field
        id={`${id}-link`}
        label="Student link"
        note="Paste it into Canvas, Blackboard, an email or your syllabus."
      >
        <div className="flex gap-2">
          <Input
            id={`${id}-link`}
            readOnly
            value={link.replace(/^https?:\/\//, "")}
            aria-describedby={`${id}-link-note`}
            onFocus={(event) => event.target.select()}
          />
          <Button variant="main" size="lg" onClick={() => void copy(link)}>
            {copied && <CheckIcon />}
            {copied ? "Copied" : "Copy"}
          </Button>
        </div>
      </Field>
      <div className="border-t pt-5 leading-relaxed text-foreground/85">
        <List>
          {made.names ? (
            <>
              <li>Students open it, type their name and start. They need no account.</li>
              <li>Your results show who has finished and what each student answered.</li>
              <li>They have nothing to hand in.</li>
            </>
          ) : (
            <>
              <li>Students open it and start. They need no account.</li>
              <li>Their answers show up in your results as they go, without names.</li>
              <li>At the end they print a report, which they can hand in for a grade.</li>
            </>
          )}
          <li>
            {made.finishLater
              ? "They can stop and carry on later, in the same browser on the same computer."
              : "They do it in one go: closing the tab loses their place."}
          </li>
        </List>
      </div>
      <Button asChild size="lg">
        <Link to="/classroom">Back to your classes</Link>
      </Button>
    </>
  );
}
