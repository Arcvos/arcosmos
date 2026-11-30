import { cn } from "cn";
import { Hint } from "#/components/apps/parts";
import { LY_PER_PC } from "#/components/apps/neighborhood/stars";
import { toggle } from "#/components/apps/viewport/overlay";
import { NAKED_EYE_G } from "./plot";
import { DISTANCES, QUALITIES, type HrSearch } from "./search";

/** The step of a list nearest a value, so a value the URL names that isn't offered still shows. */
function nearestStep(steps: (number | null)[], value: number | null) {
  if (value === null) return steps.indexOf(null);
  let best = 0;
  steps.forEach((step, i) => {
    if (step !== null && Math.abs(step - value) < Math.abs((steps[best] ?? Infinity) - value))
      best = i;
  });
  return best;
}

/**
 * The diagram's filters and guides: how far from the Sun, how well measured, whether only
 * the naked-eye stars, and whether the regions are named and the radius lines drawn.
 */
export function Controls({
  search,
  onChange,
}: {
  search: HrSearch;
  onChange: (patch: Partial<HrSearch>) => void;
}) {
  const distance = search.d ?? null;
  const quality = search.poe ?? 0;
  const regions = search.regions !== false;
  return (
    <div className="flex flex-col gap-2.5">
      <Slider
        label="Within"
        hint={
          <>
            Only the stars this near the Sun. Close in, nearly every star is a faint red dwarf; the
            rare luminous ones appear as the volume grows.
          </>
        }
        steps={DISTANCES.length}
        step={nearestStep(DISTANCES, distance)}
        onStep={(i) => onChange({ d: DISTANCES[i] ?? undefined })}
        value={
          distance === null
            ? "every star"
            : `${distance} pc · ${Math.round(distance * LY_PER_PC)} ly`
        }
      />
      <Slider
        label="Parallax"
        hint={
          <>
            Only the stars whose parallax is at least this many times its error. A star's absolute
            magnitude comes from its parallax, so better parallaxes make sharper sequences.
          </>
        }
        steps={QUALITIES.length}
        step={nearestStep(QUALITIES, quality)}
        onStep={(i) => onChange({ poe: QUALITIES[i] || undefined })}
        value={quality === 0 ? "any quality" : `≥ ${quality} × its error`}
      />
      {/* One row that scrolls sideways if it must, rather than wrapping. */}
      <div className="-mx-1 flex items-center gap-2 overflow-x-auto px-1 pb-0.5">
        <Toggle
          on={Boolean(search.eye)}
          onClick={() => onChange({ eye: search.eye ? undefined : true })}
          title={`Only the stars brighter than apparent G ${NAKED_EYE_G}, about what the eye sees under a dark sky`}
        >
          Naked eye
        </Toggle>
        <Toggle
          on={regions}
          onClick={() => onChange({ regions: regions ? false : undefined })}
          title="Name the main sequence, the giants and the white dwarfs"
        >
          Regions
        </Toggle>
        <Toggle
          on={search.bright !== false}
          onClick={() => onChange({ bright: search.bright === false ? undefined : false })}
          title="Mark and name the brightest stars in the sky, from Hipparcos: among them the supergiants, which lie beyond the nearby-stars catalogs"
        >
          Brightest
        </Toggle>
        <Toggle
          on={Boolean(search.radii)}
          onClick={() => onChange({ radii: search.radii ? undefined : true })}
          title="Draw the lines along which stars of one radius lie (approximate)"
        >
          Radius lines
        </Toggle>
      </div>
    </div>
  );
}

function Toggle({
  on,
  onClick,
  title,
  children,
}: {
  on: boolean;
  onClick: () => void;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <button type="button" aria-pressed={on} title={title} onClick={onClick} className={toggle(on)}>
      <span
        className={cn(
          "size-2 rounded-full border",
          on ? "border-nebula-soft bg-nebula-soft" : "border-muted-foreground",
        )}
      />
      {children}
    </button>
  );
}

/** A slider over a list of steps, with its value beside it. */
function Slider({
  label,
  hint,
  steps,
  step,
  onStep,
  value,
}: {
  label: string;
  hint: React.ReactNode;
  steps: number;
  step: number;
  onStep: (step: number) => void;
  value: string;
}) {
  return (
    <label className="flex items-center gap-2.5 text-xs">
      <span className="flex w-16 shrink-0 items-center gap-1 text-muted-foreground">
        {label}
        <Hint label={`About “${label}”`}>{hint}</Hint>
      </span>
      <input
        type="range"
        min={0}
        max={steps - 1}
        step={1}
        value={step}
        onChange={(event) => onStep(Number(event.target.value))}
        aria-valuetext={value}
        className="h-1.5 min-w-0 flex-1 cursor-pointer accent-nebula"
      />
      <span className="w-28 shrink-0 text-right font-mono text-[11px] text-foreground/85 tabular-nums">
        {value}
      </span>
    </label>
  );
}
