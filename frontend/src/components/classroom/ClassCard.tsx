// A class: what's assigned to it, how far its students are with each, and the question they
// missed most. Its menu renames it, deletes it, or turns its students' names on and off.
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { PencilIcon, PlusIcon, TrashIcon, UserRoundPlusIcon, UserRoundXIcon } from "lucide-react";
import type { Assignment, LabClass } from "api/rpc";
import { cn } from "cn";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Card, CardBody, CardTitle } from "#/components/ui/card";
import { FINE_PRINT } from "#/components/ui/facts";
import { FOCUS, WELL } from "#/components/ui/looks";
import { LIST_HEAD, LIST_ROW } from "#/components/ui/table";
import { createClass, deleteClass, updateClass } from "#/server/classroom";
import { APPROVAL, AskForNames, ClassFields, classInput, NO_CLASS } from "./ClassFields";
import { ConfirmDelete, FormButtons } from "./forms";
import { CopyLink } from "./CopyLink";
import { classLine, count, dayText, percent } from "./format";
import { assignedActivity, mostMissed, questionsOf } from "./insight";
import { MoreMenu } from "./MoreMenu";
import { useAction } from "./useAction";

/** The rows' columns on a wide screen: the activity, due, students, most missed, its buttons. */
const COLUMNS =
  "md:grid md:grid-cols-[minmax(0,1fr)_5rem_7rem_minmax(0,10rem)_7.5rem] md:items-center md:gap-x-5 lg:grid-cols-[minmax(0,1fr)_7rem_8.5rem_minmax(0,15rem)_7.5rem] lg:gap-x-6";

export function ClassCard({ of }: { of: LabClass }) {
  const [doing, setDoing] = useState<"rename" | "names" | "delete" | null>(null);
  const done = () => setDoing(null);
  return (
    <Card asChild flush>
      <section aria-label={classLine(of)}>
        <CardBody className={cn(of.assignments.length > 0 && "md:pb-2")}>
          <header className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-col gap-1">
              <CardTitle size="lg">
                {of.name}
                {of.names && <Badge variant="main">With names</Badge>}
              </CardTitle>
              {of.section && <p className="text-muted-foreground">{of.section}</p>}
            </div>
            <div className="flex items-center gap-1.5">
              <Button asChild size="sm">
                <Link to="/classroom/labs" search={{ class: of.id }}>
                  <PlusIcon />
                  Assign a lab
                </Link>
              </Button>
              <MoreMenu
                trigger={{
                  variant: "quiet",
                  size: "icon-sm",
                  "aria-label": `More for ${classLine(of)}`,
                }}
                choices={[
                  {
                    icon: <PencilIcon />,
                    label: "Rename the class",
                    onChoose: () => setDoing("rename"),
                  },
                  {
                    icon: of.names ? <UserRoundXIcon /> : <UserRoundPlusIcon />,
                    label: of.names ? "Stop asking for names" : "Ask for student names",
                    onChoose: () => setDoing("names"),
                  },
                  {
                    icon: <TrashIcon />,
                    label: "Delete the class",
                    onChoose: () => setDoing("delete"),
                  },
                ]}
              />
            </div>
          </header>

          {doing === "rename" && <RenameClass of={of} onDone={done} />}
          {/* Which of the two is what the class was when it opened: turning names on or off
              changes the class before the panel goes. */}
          {doing === "names" && <NamesPanel of={of} onDone={done} />}
          {doing === "delete" && <DeleteClass of={of} onDone={done} />}
        </CardBody>

        {of.assignments.length === 0 ? (
          <p className="border-t px-5 py-4 text-muted-foreground">Nothing assigned yet.</p>
        ) : (
          <div>
            <div aria-hidden="true" className={cn(LIST_HEAD, "hidden", COLUMNS)}>
              <span>Activity</span>
              <span>Due</span>
              <span>Students</span>
              <span>Most missed question</span>
            </div>
            <ul className="divide-y max-md:border-t">
              {of.assignments.map((assignment) => (
                <AssignmentRow key={assignment.id} assignment={assignment} />
              ))}
            </ul>
          </div>
        )}
      </section>
    </Card>
  );
}

function AssignmentRow({ assignment }: { assignment: Assignment }) {
  const found = assignedActivity(assignment);
  const { opened, finished, due_on } = assignment;
  const missed = mostMissed(assignment);
  const answered = assignment.steps.some((s) => s.answered > 0);
  return (
    <li className={cn(LIST_ROW, "grid grid-cols-2 gap-x-4 gap-y-3", COLUMNS)}>
      <div className="col-span-2 flex min-w-0 items-center gap-3.5 md:col-span-1">
        {found && (
          <img
            src={found.lab.image.src}
            alt=""
            width={90}
            height={56}
            loading="lazy"
            className="h-14 w-22.5 shrink-0 rounded-lg border object-cover"
          />
        )}
        <div className="flex min-w-0 flex-col gap-0.5">
          <h3 className="flex flex-wrap items-center gap-x-2 gap-y-1 text-md font-semibold">
            <Link
              to="/classroom/assignments/$id"
              params={{ id: assignment.id }}
              className={cn(FOCUS, "rounded-sm transition-colors hover:text-nebula-soft")}
            >
              {found?.activity.title ?? assignment.activity}
            </Link>
            {assignment.closed_at && <Badge variant="outline">Closed</Badge>}
          </h3>
          <p className={FINE_PRINT}>
            {found
              ? `${found.lab.short}, ${count(questionsOf(found.activity).length, "question")}`
              : "This activity is no longer offered"}
          </p>
        </div>
      </div>

      <p className="text-sm">
        <span className="text-muted-foreground md:hidden">Due: </span>
        {due_on ? (
          dayText(due_on, "short")
        ) : (
          <span className="text-muted-foreground">Any time</span>
        )}
      </p>

      <div className="flex flex-col">
        <p className="text-sm font-semibold">
          {finished > 0 ? `${finished} finished` : "None yet"}
        </p>
        <p className={FINE_PRINT}>{opened > 0 ? `${opened} opened it` : "Nobody has opened it"}</p>
      </div>

      <div className="col-span-2 flex min-w-0 flex-col md:col-span-1">
        {missed ? (
          <>
            <p className="text-sm">
              <span className="text-muted-foreground md:hidden">Most missed: </span>
              {missed.title}
            </p>
            <p className={cn(FINE_PRINT, missed.wrong * 2 > missed.summary.marked && "text-warm")}>
              {percent(missed.summary.right_first, missed.summary.marked)} right first try
            </p>
          </>
        ) : (
          <>
            <p className="text-sm">{answered ? "None missed so far" : "Nothing to show yet"}</p>
            {!answered && <p className={FINE_PRINT}>Results appear as students answer</p>}
          </>
        )}
      </div>

      <div className="col-span-2 flex items-center gap-2 md:col-span-1 md:justify-end">
        <CopyLink code={assignment.code} />
        <Button asChild size="sm">
          <Link to="/classroom/assignments/$id" params={{ id: assignment.id }}>
            Results
          </Link>
        </Button>
      </div>
    </li>
  );
}

function RenameClass({ of, onDone }: { of: LabClass; onDone: () => void }) {
  const [text, setText] = useState({ name: of.name, section: of.section ?? "" });
  const { busy, problem, run } = useAction();
  return (
    <form
      className={cn(WELL, "flex flex-col gap-4 p-4")}
      onSubmit={async (event) => {
        event.preventDefault();
        if (await run(() => updateClass({ data: { id: of.id, ...classInput(text) } }))) onDone();
      }}
    >
      <div className="grid gap-4 md:grid-cols-2">
        <ClassFields value={text} onChange={setText} autoFocus />
      </div>
      <FormButtons
        label="Save"
        busy={busy}
        disabled={!text.name.trim()}
        problem={problem}
        onCancel={onDone}
      />
    </form>
  );
}

/** Turning a class's names on or off, with what that does to students who have already started. */
function NamesPanel({ of, onDone }: { of: LabClass; onDone: () => void }) {
  const [names] = useState(!of.names);
  const { busy, problem, run } = useAction();
  const change = async () => {
    if (await run(() => updateClass({ data: { id: of.id, names } }))) onDone();
  };
  const started = of.assignments.reduce((sum, { opened }) => sum + opened, 0);
  if (!names && of.named > 0) {
    return (
      <ConfirmDelete
        inset
        title="Stop asking for student names?"
        label="Stop, and delete the names"
        keep="Keep asking"
        busy={busy}
        problem={problem}
        onDelete={() => void change()}
        onCancel={onDone}
      >
        {of.named === 1
          ? "The one name this class has is deleted, and can't be brought back."
          : `The ${of.named.toLocaleString("en-US")} names this class has are deleted, and can't be brought back.`}{" "}
        The answers stay, without names, and students who start from now on are anonymous. If you
        give credit from the list of students, download it first.
      </ConfirmDelete>
    );
  }
  return (
    <form
      className={cn(WELL, "flex flex-col gap-4 p-4")}
      onSubmit={(event) => {
        event.preventDefault();
        void change();
      }}
    >
      <div className="flex max-w-[76ch] flex-col gap-2 leading-relaxed text-muted-foreground">
        <h3 className="text-md font-semibold text-foreground">
          {names ? "Ask for student names in this class?" : "Stop asking for student names?"}
        </h3>
        {names ? (
          <>
            <p>
              Students who start a lab from now on type their name first, and you see who finished
              and what each one answered.
              {started === 1 &&
                " The one who has already started stays anonymous, as their page told them they would."}
              {started > 1 &&
                ` The ${started.toLocaleString("en-US")} who have already started stay anonymous, as their page told them they would.`}
            </p>
            <p>{APPROVAL}</p>
          </>
        ) : (
          <p>Students who start a lab from now on are anonymous. This class has no names yet.</p>
        )}
      </div>
      <FormButtons
        label={names ? "Ask for names" : "Stop asking"}
        autoFocus
        busy={busy}
        problem={problem}
        onCancel={onDone}
      />
    </form>
  );
}

function DeleteClass({ of, onDone }: { of: LabClass; onDone: () => void }) {
  const { busy, problem, run } = useAction();
  const held = of.assignments.length;
  return (
    <ConfirmDelete
      inset
      title={`Delete ${classLine(of)}?`}
      label="Delete the class"
      busy={busy}
      problem={problem}
      onDelete={() => void run(() => deleteClass({ data: { id: of.id } }))}
      onCancel={onDone}
    >
      {held > 0
        ? `Its ${count(held, "assignment")} and everything its students answered go with it, and their links stop working. This can't be undone.`
        : "It has nothing assigned. This can't be undone."}
    </ConfirmDelete>
  );
}

/**
 * The button that opens the form for a new class, and the form. For the `first` class the form
 * is open already, with nothing to cancel.
 */
export function NewClass({ first }: { first: boolean }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(NO_CLASS);
  const [names, setNames] = useState(false);
  const { busy, problem, run, forget } = useAction();
  function close() {
    setOpen(false);
    setText(NO_CLASS);
    setNames(false);
    forget();
  }
  if (!open && !first) {
    return (
      <Button className="self-start" onClick={() => setOpen(true)}>
        <PlusIcon />
        Add another class
      </Button>
    );
  }
  return (
    <Card asChild>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (await run(() => createClass({ data: { ...classInput(text), names } }))) close();
        }}
      >
        <CardTitle>{first ? "Your first class" : "A new class"}</CardTitle>
        <div className="grid gap-4 md:grid-cols-2">
          <ClassFields value={text} onChange={setText} autoFocus />
        </div>
        <AskForNames on={names} onChange={setNames} />
        <FormButtons
          label="Add the class"
          busy={busy}
          disabled={!text.name.trim()}
          problem={problem}
          onCancel={first ? undefined : close}
        />
      </form>
    </Card>
  );
}
