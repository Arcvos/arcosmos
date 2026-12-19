// What a professor can change about an assignment, behind its "More" button: the due date,
// whether it still takes answers, and deleting it. What needs a word more opens a panel under
// the page's heading (AssignmentPanel).
import { useId, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { CalendarIcon, LockIcon, LockOpenIcon, TrashIcon } from "lucide-react";
import type { Assignment } from "api/rpc";
import { cn } from "cn";
import { FINE_PRINT } from "#/components/ui/facts";
import { Field, Input } from "#/components/ui/input";
import { PANEL } from "#/components/ui/looks";
import { deleteAssignment, updateAssignment } from "#/server/classroom";
import { count } from "./format";
import { ConfirmDelete, FormButtons } from "./forms";
import { MoreMenu } from "./MoreMenu";
import { useAction } from "./useAction";

export type AssignmentChange = "due" | "close" | "delete";

export function AssignmentMenu({
  closed,
  onChoose,
}: {
  closed: boolean;
  onChoose: (change: AssignmentChange) => void;
}) {
  return (
    <MoreMenu
      trigger={{ size: "lg", className: "px-3.5", "aria-label": "More for this assignment" }}
      choices={[
        {
          icon: <CalendarIcon />,
          label: "Change the due date",
          onChoose: () => onChoose("due"),
        },
        {
          icon: closed ? <LockOpenIcon /> : <LockIcon />,
          label: closed ? "Take answers again" : "Stop taking answers",
          onChoose: () => onChoose("close"),
        },
        {
          icon: <TrashIcon />,
          label: "Delete the assignment",
          onChoose: () => onChoose("delete"),
        },
      ]}
    />
  );
}

export function AssignmentPanel({
  assignment,
  change,
  onDone,
}: {
  assignment: Assignment;
  change: AssignmentChange;
  onDone: () => void;
}) {
  const Form = { due: DueDate, close: Closing, delete: Deleting }[change];
  return <Form assignment={assignment} onDone={onDone} />;
}

interface FormProps {
  assignment: Assignment;
  onDone: () => void;
}

const FORM = cn(PANEL, "flex max-w-2xl flex-col gap-4 p-5");

function DueDate({ assignment, onDone }: FormProps) {
  const id = useId();
  const [dueOn, setDueOn] = useState(assignment.due_on ?? "");
  const { busy, problem, run } = useAction();
  return (
    <form
      className={FORM}
      onSubmit={async (event) => {
        event.preventDefault();
        const data = { id: assignment.id, dueOn: dueOn || null };
        if (await run(() => updateAssignment({ data }))) onDone();
      }}
    >
      <Field id={id} label="Due date">
        <Input
          id={id}
          type="date"
          value={dueOn}
          autoFocus
          onChange={(event) => setDueOn(event.target.value)}
        />
        <p className={FINE_PRINT}>
          Leave it empty for none. Students see it when they open the lab, and late answers still
          count.
        </p>
      </Field>
      <FormButtons label="Save" busy={busy} problem={problem} onCancel={onDone} />
    </form>
  );
}

function Closing({ assignment, onDone }: FormProps) {
  const { busy, problem, run } = useAction();
  const closed = assignment.closed_at !== null;
  return (
    <form
      className={FORM}
      onSubmit={async (event) => {
        event.preventDefault();
        const data = { id: assignment.id, closed: !closed };
        if (await run(() => updateAssignment({ data }))) onDone();
      }}
    >
      <p className="text-sm leading-relaxed text-muted-foreground">
        {closed
          ? "The student link will work again, and its answers will count here."
          : "Nobody new can start the lab, and what students answer from now on won't be counted here. What they answered already stays. You can take answers again later."}
      </p>
      <FormButtons
        label={closed ? "Take answers again" : "Stop taking answers"}
        autoFocus
        busy={busy}
        problem={problem}
        onCancel={onDone}
      />
    </form>
  );
}

function Deleting({ assignment, onDone }: FormProps) {
  const navigate = useNavigate();
  const { busy, problem, run } = useAction();
  return (
    <ConfirmDelete
      title="Delete this assignment?"
      label="Delete the assignment"
      busy={busy}
      problem={problem}
      onDelete={() =>
        void run(
          () => deleteAssignment({ data: { id: assignment.id } }),
          () => navigate({ to: "/classroom" }),
        )
      }
      onCancel={onDone}
    >
      {assignment.opened > 0
        ? `What ${count(assignment.opened, "student")} answered goes with it, and its link stops working. This can't be undone.`
        : "Its link stops working. This can't be undone."}
    </ConfirmDelete>
  );
}
