import { cn } from "cn";
import { FIELD } from "./looks";

/** A field of one line. Its label goes over it: <Field> has the two, a hint and its problem. */
export function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input type={type} data-slot="input" className={cn(FIELD, "h-11", className)} {...props} />
  );
}

/** A labelled field, with a hint at the right of its label and its problem under it. */
export function Field({
  id,
  label,
  hint,
  problem,
  children,
}: {
  /** The field's id. Point its `aria-describedby` at `<id>-note`, which the hint and the problem share. */
  id: string;
  label: string;
  hint?: string;
  problem?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-sm font-semibold">
          {label}
        </label>
        {hint && <span className="text-xs text-muted-foreground tabular-nums">{hint}</span>}
      </div>
      {children}
      <p id={`${id}-note`} role="status" className="text-xs text-destructive empty:hidden">
        {problem}
      </p>
    </div>
  );
}
