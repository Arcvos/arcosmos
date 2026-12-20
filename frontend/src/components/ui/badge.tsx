import { Slot } from "radix-ui";
import { cn } from "cn";

const VARIANTS = {
  /** What matters most of the thing it's on: new, current, yours. */
  main: "border-transparent bg-nebula/25 text-nebula-soft",
  /** A plain fact: a release, a version, a method. */
  plain: "border-transparent bg-secondary text-foreground/85",
  /** A kind or a state, quieter: a type, revoked. */
  outline: "border-input text-foreground/85",
  /** Something to know before trusting it. */
  warn: "border-transparent bg-warm/15 text-warm",
} as const;

/** A word or two on a name or a row, never a button. */
export function Badge({
  className,
  variant = "plain",
  asChild = false,
  ...props
}: React.ComponentProps<"span"> & { variant?: keyof typeof VARIANTS; asChild?: boolean }) {
  const Element = asChild ? Slot.Root : "span";
  return (
    <Element
      data-slot="badge"
      className={cn(
        "inline-flex h-5 w-fit shrink-0 items-center justify-center gap-1 rounded-full border px-2 font-sans text-2xs font-semibold whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring [&>svg]:size-3 [&>svg]:shrink-0",
        VARIANTS[variant],
        className,
      )}
      {...props}
    />
  );
}
