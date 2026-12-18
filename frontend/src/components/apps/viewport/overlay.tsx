// What the apps draw over a Viewport's frame: the inspector, its tab, and the pieces inside
// them. They share one surface and one type scale, so every app's interface reads as one
// system. Change the look here, not in an app.
import { cn } from "cn";
import { Tooltip, TooltipContent, TooltipTrigger } from "#/components/ui/tooltip";

/** The glass the inspector sits on: dark enough to read over a bright star. */
export const SURFACE =
  "rounded-xl border border-border/70 bg-background/80 shadow-xl shadow-black/40 backdrop-blur-xl";

/**
 * A card in the inspector's last section (a Viewport's `bottom`): what's picked, what the
 * drawing shows. The inspector is its surface, so it has none of its own.
 */
export function OverlayCard({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("flex min-w-0 flex-col gap-2.5", className)} {...props} />;
}

/** Small capitals over a title: what an overlay shows, such as "Picked star". */
export function Eyebrow({ children, className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      className={cn(
        "flex items-center gap-1 text-[10px] font-medium tracking-[0.16em] text-muted-foreground uppercase",
        className,
      )}
      {...props}
    >
      {children}
    </span>
  );
}

/** One key value: a label over it, the value in mono. */
export interface Fact {
  label: React.ReactNode;
  value: React.ReactNode;
  /** After the value, smaller and muted: its uncertainty, say. */
  extra?: React.ReactNode;
  /** On hover or focus: where the value comes from. Every value should say. */
  source?: React.ReactNode;
  /** Takes two columns, for a value with a name in it. */
  wide?: boolean;
}

const COLUMNS = ["", "sm:grid-cols-1", "sm:grid-cols-2", "sm:grid-cols-3", "sm:grid-cols-4"];

/**
 * Key values. On a phone, one row that scrolls sideways, so the drawing stays in view;
 * from a small screen up, a grid of one column per fact, up to `columns`.
 */
export function Facts({
  facts,
  columns = 4,
  className,
}: {
  facts: Fact[];
  columns?: number;
  className?: string;
}) {
  if (facts.length === 0) return null;
  const span = facts.reduce((n, f) => n + (f.wide ? 2 : 1), 0);
  return (
    <dl
      className={cn(
        "flex gap-x-4 overflow-x-auto [scrollbar-width:none] sm:grid sm:gap-x-3 sm:gap-y-2.5 sm:overflow-visible",
        COLUMNS[Math.max(1, Math.min(span, columns, 4))],
        className,
      )}
    >
      {facts.map((f, i) => (
        <div
          key={i}
          className={cn(
            "flex max-w-40 min-w-0 shrink-0 flex-col gap-0.5 sm:max-w-none",
            f.wide && "sm:col-span-2",
          )}
        >
          <dt className="truncate text-[11px] text-muted-foreground">{f.label}</dt>
          <dd className="flex min-w-0 flex-col font-mono text-xs leading-snug tabular-nums wrap-anywhere sm:text-[13px]">
            <Sourced source={f.source}>{f.value}</Sourced>
            {f.extra && <span className="text-[11px] text-muted-foreground">{f.extra}</span>}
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

/** A row of choices that are one control: a scale, a radius. Holds `segment`s. */
export const SEGMENTS =
  "inline-flex shrink-0 items-center gap-0.5 rounded-lg border border-border/70 bg-background/40 p-0.5";

/** One choice in SEGMENTS, a link or a button. */
export function segment(active: boolean) {
  return cn(
    "inline-flex h-6 shrink-0 items-center gap-1 rounded-md px-2.5 text-xs font-medium whitespace-nowrap transition-colors [&_svg]:size-3",
    active
      ? "bg-nebula/30 text-foreground"
      : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
  );
}

/** A choice that stands alone, on or off, as tall as SEGMENTS: "With planets", "Play". */
export function toggle(active: boolean) {
  return cn(
    "inline-flex h-7.5 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium whitespace-nowrap transition-colors disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-3",
    active
      ? "border-nebula/60 bg-nebula/25 text-foreground"
      : "border-border/70 bg-background/40 text-muted-foreground hover:text-foreground",
  );
}
