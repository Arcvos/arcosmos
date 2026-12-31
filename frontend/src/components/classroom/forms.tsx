// The ends of the dashboard's small forms: their buttons, and asking once more before
// something is deleted.
import { LoaderCircleIcon } from "lucide-react";
import { Button } from "#/components/ui/button";
import { Message, Problem } from "#/components/ui/message";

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
  /** Left out where there's nothing to go back to. */
  onCancel?: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        type="submit"
        variant="main"
        size="lg"
        autoFocus={autoFocus}
        disabled={busy || disabled}
      >
        {busy && <LoaderCircleIcon className="animate-spin" />}
        {label}
      </Button>
      {onCancel && (
        <Button variant="quiet" size="lg" type="button" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      )}
      {problem && <Problem>{problem}</Problem>}
    </div>
  );
}

export function ConfirmDelete({
  inset = false,
  title,
  label,
  busy,
  problem,
  onDelete,
  onCancel,
  keep = "Keep it",
  children,
}: {
  /** Inside a card. */
  inset?: boolean;
  title: string;
  /** The button that deletes it: "Delete the class". */
  label: string;
  busy: boolean;
  problem: string | null;
  onDelete: () => void;
  onCancel: () => void;
  /** The button that doesn't. */
  keep?: string;
  /** What goes with it. */
  children: React.ReactNode;
}) {
  return (
    <Message inset={inset} tone="error" title={title}>
      <p>{children}</p>
      {problem && <Problem>{problem}</Problem>}
      <div className="flex flex-wrap gap-2 pt-1">
        <Button variant="danger" disabled={busy} onClick={onDelete}>
          {busy && <LoaderCircleIcon className="animate-spin" />}
          {label}
        </Button>
        <Button variant="quiet" autoFocus disabled={busy} onClick={onCancel}>
          {keep}
        </Button>
      </div>
    </Message>
  );
}
