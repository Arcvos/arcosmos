// The mass–radius chart in words, in a lab's step card (components/labs/InWords.tsx), and its
// ringed planets as buttons, for the task that marks them.
import { WordsTable } from "#/components/labs/InWords";
import { CROWDING_NOTE, crowding } from "#/components/apps/viewport/density";
import { ToggleButton } from "#/components/ui/controls";
import type { PlanetFacts } from "./data";
import { DENSITY_LINES } from "./draw";
import type { Layer, Situation } from "./lab";
import { COMPOSITION_LABELS, COMPOSITIONS, MODEL_IDS, MODELS } from "./models";
import { densityRows, modelRows, placeInWords, planetStrips } from "./words";

export function ChartInWords({ s, layers }: { s: Situation | null; layers: ReadonlySet<Layer> }) {
  if (!s) return <p>The planets are still loading.</p>;
  const { strips, radii } = planetStrips(
    s.planets.map((p) => p.mass.value),
    s.planets.map((p) => p.radius.value),
  );
  const at = (p: PlanetFacts) => `${p.name}: ${placeInWords(p.mass.value, p.radius.value)}`;
  return (
    <>
      <p>
        Mass runs across and radius up, both in times Earth's, each step ten times the last. Earth
        is at 1 and 1; Jupiter is at {placeInWords(s.jupiter.mass.value, s.jupiter.radius.value)}.
      </p>
      {s.ringed.length > 0 && (
        <>
          <p>These planets are ringed:</p>
          <ul className="flex list-disc flex-col gap-0.5 pl-5">
            {s.ringed.map((p) => (
              <li key={p.name}>{at(p)}</li>
            ))}
          </ul>
        </>
      )}
      {s.madeUp && <p>The diamond is at {placeInWords(s.madeUp.mass, s.madeUp.radius)}.</p>}
      {layers.has("density") && (
        <WordsTable
          caption="Lines of equal density: the radius on each at a mass"
          heads={["Mass", ...DENSITY_LINES.map((d) => `${d} g/cm³`)]}
          rows={densityRows()}
        />
      )}
      {layers.has("models") && (
        <WordsTable
          caption="Model curves: the radius on each at a mass"
          heads={["Mass", ...MODEL_IDS.map((id) => MODELS[id].label)]}
          rows={modelRows()}
        />
      )}
      {layers.has("planets") && (
        <>
          <WordsTable
            caption="Where the planets are"
            heads={["Mass", "Planets, by radius"]}
            rows={strips.map((row) => [
              row.mass,
              crowding(row.counts, radii, [5, 20, 80]) || "none",
            ])}
          />
          <p>{CROWDING_NOTE}</p>
        </>
      )}
      {layers.has("classes") && (
        <p>
          Each planet's color says where it lies:{" "}
          {COMPOSITIONS.map((c) => COMPOSITION_LABELS[c].toLowerCase()).join("; ")}. Pick a planet
          to read which.
        </p>
      )}
      <p>
        To read a place yourself, or to pick a planet, put the focus on the chart and press Enter: a
        cursor says where it is and which planet is nearest.
      </p>
    </>
  );
}

/** The ringed planets as buttons: marking one here marks it on the chart. */
export function MarkRinged({
  ringed,
  marked,
  onMark,
}: {
  ringed: readonly PlanetFacts[];
  marked: ReadonlySet<number>;
  onMark: (planet: PlanetFacts) => void;
}) {
  return (
    <div role="group" aria-label="Planets to mark" className="flex flex-wrap gap-1.5">
      {ringed.map((p) => (
        <ToggleButton key={p.name} on={marked.has(p.index)} onClick={() => onMark(p)}>
          {p.name}
        </ToggleButton>
      ))}
    </div>
  );
}
