import { Hint } from "#/components/apps/parts";
import { LY_PER_PC } from "#/components/apps/neighborhood/stars";
import { Slider, ToggleButton } from "#/components/apps/viewport/overlay";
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
    <>
      <Slider
        label="Distance from the Sun"
        hint={
          <Hint label="About the distance">
            Only the stars this near the Sun. Close in, nearly every star is a faint red dwarf; the
            rare luminous ones appear as the volume grows.
          </Hint>
        }
        steps={DISTANCES.length}
        step={nearestStep(DISTANCES, distance)}
        onStep={(i) => onChange({ d: DISTANCES[i] ?? undefined })}
        value={
          distance === null
            ? "Every star"
            : `Within ${distance} pc (${Math.round(distance * LY_PER_PC)} ly)`
        }
      />
      <Slider
        label="Parallax quality"
        hint={
          <Hint label="About the parallax quality">
            Only the stars whose parallax is at least this many times its error. A star's absolute
            magnitude comes from its parallax, so better parallaxes make sharper sequences.
          </Hint>
        }
        steps={QUALITIES.length}
        step={nearestStep(QUALITIES, quality)}
        onStep={(i) => onChange({ poe: QUALITIES[i] || undefined })}
        value={quality === 0 ? "Any" : `At least ${quality} × its error`}
      />
      <div className="flex flex-wrap gap-2">
        <ToggleButton
          on={Boolean(search.eye)}
          onClick={() => onChange({ eye: search.eye ? undefined : true })}
          title={`Only the stars brighter than apparent G ${NAKED_EYE_G}, about what the eye sees under a dark sky`}
        >
          Naked eye
        </ToggleButton>
        <ToggleButton
          on={regions}
          onClick={() => onChange({ regions: regions ? false : undefined })}
          title="Name the main sequence, the giants and the white dwarfs"
        >
          Regions
        </ToggleButton>
        <ToggleButton
          on={search.bright !== false}
          onClick={() => onChange({ bright: search.bright === false ? undefined : false })}
          title="Mark and name the brightest stars in the sky, from Hipparcos: among them the supergiants, which lie beyond the nearby-stars catalogs"
        >
          Brightest
        </ToggleButton>
        <ToggleButton
          on={Boolean(search.radii)}
          onClick={() => onChange({ radii: search.radii ? undefined : true })}
          title="Draw the lines along which stars of one radius lie (approximate)"
        >
          Radius lines
        </ToggleButton>
      </div>
    </>
  );
}
