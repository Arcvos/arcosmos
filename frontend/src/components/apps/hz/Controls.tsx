import { cn } from "cn";
import { Hint } from "#/components/apps/parts";
import { toggle } from "#/components/apps/viewport/overlay";
import { SIZE_CLASSES, SIZE_LABELS, type SizeClass } from "./chart";
import { SIZE_LOOKS } from "./draw";
import { DISTANCES, METHODS, sizesOf, type HzSearch } from "./search";

/** The step of a list nearest a value, so a value the URL names that isn't offered still shows. */
function nearestStep(steps: readonly (number | null)[], value: number | null) {
  if (value === null) return steps.indexOf(null);
  let best = 0;
  steps.forEach((step, i) => {
    if (step !== null && Math.abs(step - value) < Math.abs((steps[best] ?? Infinity) - value))
      best = i;
  });
  return best;
}

/**
 * The chart's filters: which sizes of planet, how values the archive calculated count, how
 * the planets were found, and how near the Sun; and whether the zone's inner edge is drawn
 * for other planet masses too.
 */
export function Controls({
  search,
  onChange,
}: {
  search: HzSearch;
  onChange: (patch: Partial<HzSearch>) => void;
}) {
  const sizes = sizesOf(search.sizes) ?? SIZE_CLASSES;
  const flip = (size: SizeClass) => {
    const next = sizes.includes(size) ? sizes.filter((s) => s !== size) : [...sizes, size];
    // Leaving none shown would be an empty chart: every size comes back instead.
    const kept = SIZE_CLASSES.filter((s) => next.includes(s));
    onChange({
      sizes: kept.length === 0 || kept.length === SIZE_CLASSES.length ? undefined : kept.join(","),
    });
  };
  const distance = search.ly ?? null;

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-col gap-1.5">
        <span className="flex items-center gap-1 text-xs text-muted-foreground">
          Sizes
          <Hint label="About the sizes">
            By the planet's radius as a paper measured it. Most planets up to 1.6 Earth radii that
            have a measured mass are dense enough to be rock; above about 6 they're giants. A radius
            the archive calculated from the mass alone counts as no measured radius, unless
            “Calculated radii” is on, and is drawn hollow.
          </Hint>
        </span>
        <div className="flex flex-wrap gap-1.5">
          {SIZE_CLASSES.map((size) => (
            <button
              key={size}
              type="button"
              aria-pressed={sizes.includes(size)}
              onClick={() => flip(size)}
              className={toggle(sizes.includes(size))}
            >
              <span
                className="size-2 rounded-full"
                style={{
                  background: sizes.includes(size) ? SIZE_LOOKS[size].color : "transparent",
                }}
              />
              {SIZE_LABELS[size]}
            </button>
          ))}
        </div>
      </div>

      <label className="flex items-center gap-2.5 text-xs">
        <span className="flex w-16 shrink-0 items-center gap-1 text-muted-foreground">
          Method
          <Hint label="About the discovery method">
            How the planet was discovered. Transits find planets close to their star, so they crowd
            the left of the chart; radial velocities and imaging reach farther out.
          </Hint>
        </span>
        <select
          value={search.method ?? ""}
          onChange={(event) => onChange({ method: event.target.value || undefined })}
          className="h-7 min-w-0 flex-1 rounded-md border border-border/70 bg-background/40 px-2 text-xs"
        >
          <option value="">Any method</option>
          {METHODS.map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>

      <label className="flex items-center gap-2.5 text-xs">
        <span className="flex w-16 shrink-0 items-center gap-1 text-muted-foreground">
          Within
          <Hint label="About the distance">
            Only planets this near the Sun, by the distance the archive gives their system.
          </Hint>
        </span>
        <input
          type="range"
          min={0}
          max={DISTANCES.length - 1}
          step={1}
          value={nearestStep(DISTANCES, distance)}
          onChange={(event) => onChange({ ly: DISTANCES[Number(event.target.value)] ?? undefined })}
          aria-valuetext={distance === null ? "any distance" : `${distance} light-years`}
          className="h-1.5 min-w-0 flex-1 cursor-pointer accent-nebula"
        />
        <span className="w-24 shrink-0 text-right font-mono text-[11px] text-foreground/85 tabular-nums">
          {distance === null ? "any distance" : `${distance.toLocaleString("en-US")} ly`}
        </span>
      </label>

      <div className="flex flex-wrap items-center gap-1.5">
        <Toggle
          on={Boolean(search.calcr)}
          onClick={() => onChange({ calcr: search.calcr ? undefined : true })}
          title="Count a radius the archive calculated from the planet's mass by its value. Such a radius is an estimate of what a planet of that mass might be, often from a minimum mass"
        >
          Calculated radii
        </Toggle>
        <Toggle
          on={search.calc === "hide"}
          onClick={() => onChange({ calc: search.calc === "hide" ? undefined : "hide" })}
          title="Leave out planets whose starlight the archive calculated from its star and orbit, rather than took from a paper"
        >
          Papers' starlight only
        </Toggle>
        <Toggle
          on={Boolean(search.masses)}
          onClick={() => onChange({ masses: search.masses ? undefined : true })}
          title="Also draw the runaway-greenhouse edge for a planet of 0.1 and of 5 Earth masses: a heavier planet holds water closer in"
        >
          Other masses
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
