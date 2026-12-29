// A system's orbits in words, in a lab's step card (components/labs/InWords.tsx), and its
// planets as buttons, for a task that marks them.
import type { HabitableZone } from "@arcosmos/astronomy";
import { roundToSignificant } from "@arcosmos/astronomy";
import { ToggleButton } from "#/components/ui/controls";
import type { DiagramPlanet } from "./orbits";
import type { OverlayOrbit } from "./zone";

const au = (a: number) => `${roundToSignificant(a, 3)} AU`;

/**
 * What is drawn from the star outward: each orbit with its distance, and where the zone's bands
 * begin and end among them, as the drawing shows it, without the edges' own distances.
 */
export function outward(
  planets: readonly DiagramPlanet[],
  overlay: readonly OverlayOrbit[],
  zone: HabitableZone | null,
): string[] {
  const d = zone?.distance;
  return [
    ...planets.map((p) => ({ a: p.a, text: `${p.name}'s orbit, ${au(p.a)}` })),
    ...overlay.map((o) => ({
      a: o.a,
      text: `${o.name}'s orbit around the Sun, ${au(o.a)}, dashed, to compare`,
    })),
    ...(d
      ? [
          { a: d.recentVenus, text: "The wider band begins" },
          { a: d.runawayGreenhouse, text: "The inner band begins" },
          { a: d.maximumGreenhouse, text: "The inner band ends" },
          { a: d.earlyMars, text: "The wider band ends" },
        ]
      : []),
  ]
    .sort((x, y) => x.a - y.a)
    .map((x) => x.text);
}

export function OrbitsInWords({
  hostName,
  planets,
  overlay,
  zone,
}: {
  hostName: string;
  planets: readonly DiagramPlanet[];
  overlay: readonly OverlayOrbit[];
  zone: HabitableZone | null;
}) {
  return (
    <>
      <p>
        {hostName} is at the center, its planets' orbits around it
        {zone ? ", and the habitable zone is two bands, one inside the other" : ""}. From the star
        outward:
      </p>
      <ol className="flex list-decimal flex-col gap-0.5 pl-5">
        {outward(planets, overlay, zone).map((text) => (
          <li key={text}>{text}</li>
        ))}
      </ol>
      <p>An orbit's distance is its average: an eccentric one swings nearer and farther.</p>
    </>
  );
}

/** The drawn planets as buttons, nearest the star first: marking one here marks it on its orbit. */
export function MarkPlanets({
  planets,
  marked,
  onMark,
}: {
  planets: readonly DiagramPlanet[];
  marked: readonly string[];
  onMark: (id: string) => void;
}) {
  return (
    <div role="group" aria-label="Planets to mark" className="flex flex-wrap gap-1.5">
      {[...planets]
        .sort((x, y) => x.a - y.a)
        .map((p) => (
          <ToggleButton key={p.id} on={marked.includes(p.id)} onClick={() => onMark(p.id)}>
            {p.label}
          </ToggleButton>
        ))}
    </div>
  );
}
