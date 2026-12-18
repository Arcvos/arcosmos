// The small pieces an app's card is made of: values, choices, switches and sliders, in one
// type scale, so every app's interface reads as one system. The glass they sit on and the
// buttons are in surface.ts, and the card itself in card.tsx. Change the look here, not in an app.
import { cn } from "cn";
import { Tooltip, TooltipContent, TooltipTrigger } from "#/components/ui/tooltip";
import { FOCUS } from "./surface";

/** A line of plain text in a card: what a control does, what a value leaves out. */
export const FINE_PRINT = "text-[13px] leading-snug text-muted-foreground";

/** The name of a group in a card, over it: "Papers", "Drawn from". */
export function GroupLabel({ children, className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      className={cn(
        "flex items-center gap-1.5 text-[13px] leading-snug font-semibold text-foreground/85",
        className,
      )}
      {...props}
    >
      {children}
    </span>
  );
}

/** One value at a glance: a label, the value large under it, its uncertainty beneath. */
export interface Fact {
  label: React.ReactNode;
  value: React.ReactNode;
  /** Under the value, smaller and muted: its uncertainty, say. */
  extra?: React.ReactNode;
  /** On hover or focus: where the value comes from. Every value should say. */
  source?: React.ReactNode;
  /** Takes two columns, for a value with a name in it. */
  wide?: boolean;
  /** A dot of this color before the value: the color a star is drawn in. */
  swatch?: string;
}

/** A value longer than this, in characters, doesn't fit three columns at the larger size. */
const SHORT = 9;

const isLong = ({ value }: Fact) =>
  typeof value === "string" || typeof value === "number" ? String(value).length > SHORT : true;

const COLUMNS = {
  1: "grid-cols-1",
  2: "grid-cols-2",
  3: "grid-cols-3",
  4: "grid-cols-2 sm:grid-cols-4",
} as const;

/**
 * Values at a glance, in a grid: three to a row where all are short, else two, unless
 * `columns` says. One size for all, so they line up.
 */
export function Facts({
  facts,
  columns,
  className,
}: {
  facts: Fact[];
  columns?: keyof typeof COLUMNS;
  className?: string;
}) {
  if (facts.length === 0) return null;
  const long = facts.some(isLong);
  // Two share the row, and four go two by two, rather than leave one alone on its row.
  const across = columns ?? (long || facts.length <= 2 || facts.length === 4 ? 2 : 3);
  return (
    <dl className={cn("grid gap-x-3 gap-y-3", COLUMNS[across], className)}>
      {facts.map((f, i) => (
        <div key={i} className={cn("flex min-w-0 flex-col gap-0.5", f.wide && "col-span-2")}>
          <dt className="truncate text-[13px] text-muted-foreground">{f.label}</dt>
          <dd className="flex min-w-0 flex-col gap-0.5 tabular-nums">
            <span className="flex min-w-0 items-center gap-2">
              {f.swatch && (
                <span
                  aria-hidden="true"
                  className="size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: f.swatch, boxShadow: `0 0 8px ${f.swatch}` }}
                />
              )}
              <span
                className={cn(
                  "min-w-0 leading-snug font-semibold wrap-break-word",
                  long ? "text-[15px]" : "text-base lg:text-[17px]",
                )}
              >
                <Sourced source={f.source}>{f.value}</Sourced>
              </span>
            </span>
            {f.extra && <span className="text-[13px] text-muted-foreground">{f.extra}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** A value that names its source on hover or focus. */
export function Sourced({
  source,
  children,
}: {
  source: React.ReactNode;
  children: React.ReactNode;
}) {
  if (!source) return <span>{children}</span>;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          tabIndex={0}
          className="w-fit cursor-help rounded-sm underline decoration-transparent decoration-dotted underline-offset-4 transition-colors hover:decoration-muted-foreground"
        >
          {children}
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-72 text-pretty">
        {/* One span: the content is a flex row, which would set text and markup side by side. */}
        <span>{source}</span>
      </TooltipContent>
    </Tooltip>
  );
}

/** A row of choices that are one control: a scale, a radius, a card's tabs. Holds `segment`s. */
export const SEGMENTS = "flex min-w-0 gap-0.5 rounded-xl bg-white/7 p-[3px]";

/** One choice in SEGMENTS, a link or a button. They share its width. */
export function segment(active: boolean) {
  return cn(
    FOCUS,
    "flex h-9.5 min-w-0 flex-auto items-center justify-center gap-1.5 rounded-[9px] px-2 text-sm font-semibold whitespace-nowrap transition-colors [&_svg]:size-4 [&_svg]:shrink-0",
    active ? "bg-white/18 text-foreground" : "text-muted-foreground hover:text-foreground",
  );
}

/** A choice that stands alone, on or off: "With planets", "Play". */
export function toggle(active: boolean) {
  return cn(
    FOCUS,
    "inline-flex h-9.5 shrink-0 items-center justify-center gap-2 rounded-[10px] border px-3 text-[13px] font-semibold whitespace-nowrap transition-colors disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0",
    active
      ? "border-nebula bg-nebula/30 text-foreground hover:bg-nebula/40"
      : "border-white/15 bg-white/7 text-foreground/85 hover:bg-white/14 hover:text-foreground",
  );
}

/** A dot in a `toggle`, lit while it's on. */
export function ToggleDot({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "size-2 shrink-0 rounded-full border",
        on ? "border-white bg-white" : "border-muted-foreground",
      )}
    />
  );
}

/** A switch over the drawing: a filter, a guide. */
export function ToggleButton({
  on,
  onClick,
  title,
  children,
}: {
  on: boolean;
  onClick: () => void;
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <button type="button" aria-pressed={on} title={title} onClick={onClick} className={toggle(on)}>
      <ToggleDot on={on} />
      {children}
    </button>
  );
}

/** A slider over steps, 0 to `steps` − 1, its name and value over it. */
export function Slider({
  label,
  hint,
  steps,
  step,
  onStep,
  value,
  disabled,
  className,
}: {
  label: string;
  /** A Hint beside the name. */
  hint?: React.ReactNode;
  steps: number;
  step: number;
  onStep: (step: number) => void;
  /** What the step stands for, in words. */
  value: string;
  disabled?: boolean;
  /** The track's own color: "accent-habitable". */
  className?: string;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="flex items-baseline justify-between gap-3 text-[13px] leading-snug">
        <span className="flex items-center gap-1.5 text-muted-foreground">
          {label}
          {hint}
        </span>
        <span className="text-right font-semibold tabular-nums">{value}</span>
      </span>
      <input
        type="range"
        min={0}
        max={steps - 1}
        step={1}
        value={step}
        disabled={disabled}
        onChange={(event) => onStep(Number(event.target.value))}
        aria-label={label}
        aria-valuetext={value}
        className={cn(
          "h-5 w-full min-w-0 cursor-pointer accent-nebula disabled:cursor-default disabled:opacity-50",
          className,
        )}
      />
    </label>
  );
}

/** A menu of choices too many for SEGMENTS, as a <select>. */
export const SELECT = cn(
  FOCUS,
  "h-9.5 w-full min-w-0 cursor-pointer rounded-[10px] border border-white/15 bg-[rgb(28_29_36)] px-3 text-sm font-semibold text-foreground",
);
