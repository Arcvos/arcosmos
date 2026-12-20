// Choices, switches, sliders and menus: the controls that aren't a button (button.tsx) or a
// field (input.tsx). The same on a page and over a drawing.
import { useId } from "react";
import { cn } from "cn";
import { FINE_PRINT } from "./facts";
import { FOCUS, WELL } from "./looks";

/** A row of choices that are one control: a scale, a radius, a card's tabs. Holds `segment`s. */
export const SEGMENTS = "flex min-w-0 gap-0.5 rounded-xl bg-muted p-[3px]";

/** One choice in SEGMENTS, a link or a button. They share its width. */
export function segment(active: boolean) {
  return cn(
    FOCUS,
    "flex h-9.5 min-w-0 flex-auto items-center justify-center gap-1.5 rounded-[calc(var(--radius-xl)-3px)] px-2 text-sm font-semibold whitespace-nowrap transition-colors [&_svg]:size-4 [&_svg]:shrink-0",
    active ? "bg-white/18 text-foreground" : "text-muted-foreground hover:text-foreground",
  );
}

/** A choice that stands alone, on or off: "With planets", "Play". */
export function toggle(active: boolean) {
  return cn(
    FOCUS,
    "inline-flex h-9.5 shrink-0 items-center justify-center gap-2 rounded-lg border px-3 text-xs font-semibold whitespace-nowrap transition-colors disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0",
    active
      ? "border-nebula bg-nebula/30 text-foreground hover:bg-nebula/40"
      : "border-input bg-muted text-foreground/85 hover:bg-accent hover:text-foreground",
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

/**
 * A setting of a form or a page, off or on, with a sentence about it. `label` and `note` both
 * say what turning it on does, and read the same whichever way it is set: what changes is the
 * switch. What only matters once it's on goes in `children`, shown while it is.
 */
export function Switch({
  on,
  onChange,
  label,
  note,
  children,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  /** What turning it on does, as an instruction: "Ask for student names". */
  label: string;
  /** What that means, and, if it isn't plain, what off means: "When this is off, …". */
  note: string;
  children?: React.ReactNode;
}) {
  const id = useId();
  return (
    <div className={cn(WELL, "flex items-start justify-between gap-6 p-4")}>
      <div className="flex min-w-0 flex-col gap-1">
        <label htmlFor={id} className="cursor-pointer text-sm font-semibold">
          {label}
        </label>
        <div id={`${id}-note`} className={cn(FINE_PRINT, "flex flex-col gap-2")}>
          <p>{note}</p>
          {on && children}
        </div>
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={on}
        aria-describedby={`${id}-note`}
        onClick={() => onChange(!on)}
        className={cn(
          FOCUS,
          "flex h-6.5 w-11 shrink-0 items-center rounded-full p-[3px] transition-colors",
          on ? "bg-nebula" : "bg-white/20 hover:bg-white/28",
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            "size-5 rounded-full bg-white transition-transform motion-reduce:transition-none",
            on && "translate-x-4.5",
          )}
        />
      </button>
    </div>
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
  /** Its own color, as a text color: "text-habitable". */
  className?: string;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="flex items-baseline justify-between gap-3 text-xs leading-snug">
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
        style={{ "--at": step / Math.max(1, steps - 1) } as React.CSSProperties}
        className={cn(
          FOCUS,
          "slider h-5 w-full min-w-0 cursor-pointer rounded-md text-nebula disabled:cursor-default disabled:opacity-50",
          className,
        )}
      />
    </label>
  );
}

/** A menu of choices too many for SEGMENTS, as a <select>. */
export const SELECT = cn(
  FOCUS,
  "h-9.5 w-full min-w-0 cursor-pointer rounded-lg border border-input bg-control px-3 text-sm font-semibold text-foreground",
);
