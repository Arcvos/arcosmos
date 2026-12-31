import { ChevronDownIcon } from "lucide-react";
import { cn } from "cn";
import { FINE_PRINT } from "./facts";
import { FIELD } from "./looks";

/** A field of one line. Its label goes over it, which <Field> has, with a note and its problem. */
export function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input type={type} data-slot="input" className={cn(FIELD, "h-11", className)} {...props} />
  );
}

/** A field whose answer is one of a list, as a <select>: the same box, and an arrow in it. */
export function Select({ className, ...props }: React.ComponentProps<"select">) {
  return (
    <div className="relative">
      <select
        data-slot="select"
        className={cn(FIELD, "h-11 cursor-pointer appearance-none bg-control pr-10", className)}
        {...props}
      />
      <ChevronDownIcon
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 right-3.5 my-auto size-4 text-muted-foreground"
      />
    </div>
  );
}

/** A labelled field, with a hint at the right of its label, and its note and its problem under it. */
export function Field({
  id,
  label,
  hint,
  note,
  problem,
  children,
}: {
  /** The field's id. Point its `aria-describedby` at `<id>-note`, which the note and the problem share. */
  id: string;
  label: string;
  /** A few words: "Optional", a count of characters. */
  hint?: string;
  /** A sentence: what the answer is for, or what leaving it empty does. */
  note?: React.ReactNode;
  problem?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <label id={`${id}-label`} htmlFor={id} className="text-sm font-semibold">
          {label}
        </label>
        {hint && <span className="text-xs text-muted-foreground tabular-nums">{hint}</span>}
      </div>
      {children}
      <div id={`${id}-note`} className="contents">
        {note && <p className={FINE_PRINT}>{note}</p>}
        <p role="status" className="text-xs text-destructive empty:hidden">
          {problem}
        </p>
      </div>
    </div>
  );
}
