// The ends of the dashboard's small forms: their buttons, and asking once more before
// something is deleted.
import { LoaderCircleIcon } from "lucide-react";
import { Button } from "#/components/ui/button";
import { Message } from "#/components/ui/message";

export function FormButtons({
  label,
  autoFocus,
  busy,
  disabled = false,
  problem,
  onCancel,
}: {
  /** The submit button: "Save". */
  label: string;
  /** Takes the focus as it opens: for a form with no field to take it. */
  autoFocus?: boolean;
  busy: boolean;
  disabled?: boolean;
  /** Why it didn't go, as a sentence. */
  problem: string | null;
  onCancel: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="submit" variant="main" autoFocus={autoFocus} disabled={busy || disabled}>
        {busy && <LoaderCircleIcon className="animate-spin" />}
        {label}
      </Button>
      <Button variant="quiet" type="button" disabled={busy} onClick={onCancel}>
        Cancel
      </Button>
      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}
    </div>
  );
}

export function ConfirmDelete({
  title,
  label,
  busy,
  problem,
  onDelete,
  onCancel,
  children,
}: {
  title: string;
  /** The button that deletes it: "Delete the class". */
  label: string;
  busy: boolean;
  problem: string | null;
  onDelete: () => void;
  onCancel: () => void;
  /** What goes with it. */
  children: React.ReactNode;
}) {
  return (
    <Message inset tone="error" title={title}>
      <p>{children}</p>
      {problem && <p className="text-destructive">{problem}</p>}
      <div className="flex gap-2 pt-1">
        <Button variant="danger" size="sm" disabled={busy} onClick={onDelete}>
          {busy && <LoaderCircleIcon className="animate-spin" />}
          {label}
        </Button>
        <Button variant="quiet" size="sm" autoFocus disabled={busy} onClick={onCancel}>
          Keep it
        </Button>
      </div>
    </Message>
  );
}
