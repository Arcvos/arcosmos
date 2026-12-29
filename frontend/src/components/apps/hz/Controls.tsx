import { Hint } from "#/components/apps/parts";
import { SELECT, Slider, toggle, ToggleButton } from "#/components/ui/controls";
import { GroupLabel } from "#/components/ui/facts";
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
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-col gap-2">
        <GroupLabel>
          Sizes
          <Hint label="About the sizes">
            By the planet's radius as a paper measured it. Most planets up to 1.6 Earth radii that
            have a measured mass are dense enough to be rock; above about 6 they're giants. A radius
            the archive calculated from the mass alone counts as no measured radius, unless
            “Calculated radii” is on, and is drawn hollow.
          </Hint>
        </GroupLabel>
        <div className="flex flex-wrap gap-1.5">
          {SIZE_CLASSES.map((size) => (
            <button
              key={size}
              type="button"
              aria-pressed={sizes.includes(size)}
              onClick={() => flip(size)}
              className={toggle(sizes.includes(size))}
            >
              {/* The color its points are drawn in, whether they're shown or not. */}
              <span
                aria-hidden="true"
                className="size-2.5 shrink-0 rounded-full border-2"
                style={{
                  borderColor: SIZE_LOOKS[size].color,
                  background: sizes.includes(size) ? SIZE_LOOKS[size].color : "transparent",
                }}
              />
              {SIZE_LABELS[size]}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <GroupLabel>
          Discovery method
          <Hint label="About the discovery method">
            How the planet was discovered. Transits find planets close to their star, so they crowd
            the left of the chart; radial velocities and imaging reach farther out.
          </Hint>
        </GroupLabel>
        <select
          aria-label="Discovery method"
          value={search.method ?? ""}
          onChange={(event) => onChange({ method: event.target.value || undefined })}
          className={SELECT}
        >
          <option value="">Any method</option>
          {METHODS.map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </div>

      <Slider
        label="Within"
        hint={
          <Hint label="About the distance">
            Only planets whose star is this near the Sun, by the star's distance as Arcosmos derives
            it, mostly from its parallax. The archive's own is far off for some nearby stars.
          </Hint>
        }
        steps={DISTANCES.length}
        step={nearestStep(DISTANCES, distance)}
        onStep={(step) => onChange({ ly: DISTANCES[step] ?? undefined })}
        value={
          distance === null ? "Any distance" : `${distance.toLocaleString("en-US")} light-years`
        }
      />

      <div className="flex flex-wrap items-center gap-1.5">
        <ToggleButton
          on={Boolean(search.calcr)}
          onClick={() => onChange({ calcr: search.calcr ? undefined : true })}
          title="Count a radius the archive calculated from the planet's mass by its value. Such a radius is an estimate of what a planet of that mass might be, often from a minimum mass"
        >
          Calculated radii
        </ToggleButton>
        <ToggleButton
          on={search.calc === "hide"}
          onClick={() => onChange({ calc: search.calc === "hide" ? undefined : "hide" })}
          title="Leave out planets whose starlight the archive calculated from its star and orbit, rather than took from a paper"
        >
          Papers' starlight only
        </ToggleButton>
        <ToggleButton
          on={Boolean(search.masses)}
          onClick={() => onChange({ masses: search.masses ? undefined : true })}
          title="Also draw the runaway-greenhouse edge for a planet of 0.1 and of 5 Earth masses: a heavier planet holds water closer in"
        >
          Other masses
        </ToggleButton>
      </div>
    </div>
  );
}
