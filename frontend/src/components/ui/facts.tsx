// Values and the small text around them, in one type scale: what a card, on a page or over a
// drawing, says of a star, a planet, a key.
import { cn } from "cn";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";

/** A line of plain text in a card: what a control does, what a value leaves out. */
export const FINE_PRINT = "text-xs leading-snug text-muted-foreground";

/** The name of a group in a card, over it: "Papers", "Drawn from". */
export function GroupLabel({ children, className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      className={cn(
        "flex items-center gap-1.5 text-xs leading-snug font-semibold text-foreground/85",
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
          <dt className="truncate text-xs text-muted-foreground">{f.label}</dt>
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
                  long ? "text-md" : "text-base lg:text-lg",
                )}
              >
                <Sourced source={f.source}>{f.value}</Sourced>
              </span>
            </span>
            {f.extra && <span className="text-xs text-muted-foreground">{f.extra}</span>}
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
