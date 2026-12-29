// Notes on the drawing: a small card beside what it's about (a body, a selection), which the
// instrument places as it draws (the scale's ChainCanvas places each body's). On a wider
// screen a note shows its values; on a phone it's a chip that opens the details drawer.
// The step's subject gets a larger note ("lead") than the bodies beside it.
import { ChevronRightIcon } from "lucide-react";
import { cn } from "cn";
import { LAB_SURFACE } from "./surface";

const NOTE_SURFACE = cn(LAB_SURFACE, "bg-[rgb(9_8_22/0.86)] backdrop-blur-[10px]");

/**
 * A note's card, for a wider screen: the lead's 16rem wide (18rem from xl) with room for a sentence,
 * the others narrower. With `onOpen` the whole card is a button that opens its details.
 */
export function NoteCard({
  lead = false,
  onOpen,
  openLabel,
  className,
  children,
}: {
  lead?: boolean;
  onOpen?: () => void;
  /** What opening it does, for assistive technology: "The Sun: show its details". */
  openLabel?: string;
  className?: string;
  children: React.ReactNode;
}) {
  const classes = cn(
    NOTE_SURFACE,
    "flex flex-col rounded-lg text-left",
    lead ? "w-64 gap-2.5 px-4 py-3.5 xl:w-72" : "w-max max-w-72 min-w-40 gap-1.5 px-3.5 py-3",
    className,
  );
  return onOpen ? (
    <button
      type="button"
      onClick={onOpen}
      // Its name is what it shows; this, what pressing it does.
      aria-description={openLabel}
      className={cn(
        classes,
        "transition-colors outline-none hover:border-nebula/50 focus-visible:ring-2 focus-visible:ring-ring",
      )}
    >
      {children}
    </button>
  ) : (
    <div className={classes}>{children}</div>
  );
}

/** A note's title: what it's about. */
export function NoteTitle({
  lead = false,
  children,
}: {
  lead?: boolean;
  children: React.ReactNode;
}) {
  return <span className={cn("font-semibold", lead ? "text-base" : "text-md")}>{children}</span>;
}

/** A note's values, a label beside each, the value in mono. */
export function NoteValues({ rows }: { rows: [label: string, value: React.ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-2.5 gap-y-1">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="font-mono text-xs font-medium whitespace-nowrap">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * A note on a phone: a chip with its title and one value, which opens its details. The
 * lead's is a wider pill with both on one line.
 */
export function NoteChip({
  lead = false,
  title,
  value,
  onOpen,
  openLabel,
  className,
}: {
  lead?: boolean;
  title: string;
  value: string;
  onOpen: () => void;
  openLabel: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      // Its name is what it shows; this, what pressing it does.
      aria-description={openLabel}
      className={cn(
        NOTE_SURFACE,
        "flex h-11 items-center border-nebula/30 outline-none focus-visible:ring-2 focus-visible:ring-ring",
        lead
          ? "w-max max-w-[calc(100vw-1rem)] gap-2 rounded-full pr-2.5 pl-3.5"
          : "w-max min-w-16 flex-col justify-center gap-px rounded-lg px-2.5",
        className,
      )}
    >
      <span className="text-xs font-semibold whitespace-nowrap">{title}</span>
      <span
        className={cn(
          "font-mono text-xs font-medium whitespace-nowrap text-foreground/80",
          lead && "min-w-0 flex-1 truncate text-left",
        )}
      >
        {value}
      </span>
      {lead && <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />}
    </button>
  );
}
