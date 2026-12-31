// What a professor can change about an assignment, behind its "More" button: the due date,
// whether it still takes answers, and deleting it. What needs a word more opens a panel under
// the page's heading (AssignmentPanel).
import { useId, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { CalendarIcon, HistoryIcon, LockIcon, LockOpenIcon, TrashIcon } from "lucide-react";
import type { Assignment } from "api/rpc";
import { Card, CardTitle } from "#/components/ui/card";
import { DatePicker } from "#/components/ui/date-picker";
import { Field } from "#/components/ui/input";
import { deleteAssignment, updateAssignment } from "#/server/classroom";
import { FINISH_LATER, count } from "./format";
import { ConfirmDelete, FormButtons } from "./forms";
import { MoreMenu } from "./MoreMenu";
import { useAction } from "./useAction";

export type AssignmentChange = "due" | "later" | "close" | "delete";

export function AssignmentMenu({
  closed,
  finishLater,
  onChoose,
}: {
  closed: boolean;
  finishLater: boolean;
  onChoose: (change: AssignmentChange) => void;
}) {
  return (
    <MoreMenu
      trigger={{ size: "icon-lg", "aria-label": "More for this assignment" }}
      choices={[
        {
          icon: <CalendarIcon />,
          label: "Change the due date",
          onChoose: () => onChoose("due"),
        },
        {
          icon: <HistoryIcon />,
          label: finishLater ? "Make students finish in one go" : FINISH_LATER.label,
          onChoose: () => onChoose("later"),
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
  const Form = { due: DueDate, later: FinishingLater, close: Closing, delete: Deleting }[change];
  return <Form assignment={assignment} onDone={onDone} />;
}

interface FormProps {
  assignment: Assignment;
  onDone: () => void;
}

function DueDate({ assignment, onDone }: FormProps) {
  const id = useId();
  const [dueOn, setDueOn] = useState(assignment.due_on ?? "");
  const { busy, problem, run } = useAction();
  return (
    <Card asChild className="max-w-2xl">
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          const data = { id: assignment.id, dueOn: dueOn || null };
          if (await run(() => updateAssignment({ data }))) onDone();
        }}
      >
        <Field
          id={id}
          label="Due date"
          note="Leave it empty for none. Students see it when they open the lab, and late answers still count."
        >
          <DatePicker
            id={id}
            value={dueOn}
            autoFocus
            aria-describedby={`${id}-note`}
            onChange={setDueOn}
          />
        </Field>
        <FormButtons label="Save" busy={busy} problem={problem} onCancel={onDone} />
      </form>
    </Card>
  );
}

function FinishingLater({ assignment, onDone }: FormProps) {
  const { busy, problem, run } = useAction();
  const on = assignment.finish_later;
  return (
    <Card asChild className="max-w-2xl">
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          const data = { id: assignment.id, finishLater: !on };
          if (await run(() => updateAssignment({ data }))) onDone();
        }}
      >
        <CardTitle
          text={
            on
              ? "Closing the tab will lose a student's place. Work a browser has already stays there until its student opens the link again, or for 30 days. The answers you have aren't affected."
              : `${FINISH_LATER.does} ${FINISH_LATER.shared} A student who has started gets this by opening the link again in the same tab.`
          }
        >
          {on ? "Make students finish in one go?" : "Let students finish later?"}
        </CardTitle>
        <FormButtons
          label={on ? "Make them finish in one go" : "Let them finish later"}
          autoFocus
          busy={busy}
          problem={problem}
          onCancel={onDone}
        />
      </form>
    </Card>
  );
}

function Closing({ assignment, onDone }: FormProps) {
  const { busy, problem, run } = useAction();
  const closed = assignment.closed_at !== null;
  return (
    <Card asChild className="max-w-2xl">
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          const data = { id: assignment.id, closed: !closed };
          if (await run(() => updateAssignment({ data }))) onDone();
        }}
      >
        <CardTitle
          text={
            closed
              ? "The student link will work again, and its answers will count here."
              : "Nobody new can start the lab, and what students answer from now on won't be counted here. What they answered already stays. You can take answers again later."
          }
        >
          {closed ? "Take answers again?" : "Stop taking answers?"}
        </CardTitle>
        <FormButtons
          label={closed ? "Take answers again" : "Stop taking answers"}
          autoFocus
          busy={busy}
          problem={problem}
          onCancel={onDone}
        />
      </form>
    </Card>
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
