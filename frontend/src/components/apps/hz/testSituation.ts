// Situations made by hand, for tests of the lab interface (lab.test.ts) and of the activities
// built on it (the private repo's labs). The systems are placed by the package's model, as
// the system view places them; the chart's counts are made up.
import {
  habitableZone,
  habitableZoneFlux,
  habitableZonePlace,
  NOMINAL_SOLAR_TEMPERATURE,
} from "@arcosmos/astronomy";
import type { Census, Counts, SizeClass } from "./chart";
import type { PickedPlanet, Situation, SystemSituation } from "./lab";

/** A system's situation: its star, and its planets by name and orbit (AU), placed by L / a². */
export function systemOf(
  host: string,
  luminosity: number,
  temperature: number,
  planets: [name: string, a: number][],
): SystemSituation {
  const zone = habitableZone(temperature, luminosity);
  return {
    host,
    luminosity,
    temperature,
    clamped: zone.clamped,
    edges: zone.distance,
    planets: planets
      .map(([name, a]) => {
        const starlight = luminosity / a ** 2;
        return { name, a, starlight, place: habitableZonePlace(starlight, temperature) };
      })
      .sort((x, y) => x.a - y.a),
  };
}

/** The Sun's planets out to Jupiter, at JPL's semi-major axes. */
export const SOLAR_SYSTEM = systemOf("Sun", 1, NOMINAL_SOLAR_TEMPERATURE, [
  ["Mercury", 0.387],
  ["Venus", 0.7233],
  ["Earth", 1.0],
  ["Mars", 1.5237],
  ["Jupiter", 5.2029],
]);

/** TRAPPIST-1 as the archive gives it (log L = −3.26, 2566 K), its planets at Agol et al. 2021's orbits. */
export const TRAPPIST_1 = systemOf("TRAPPIST-1", 10 ** -3.26, 2566, [
  ["TRAPPIST-1 b", 0.01154],
  ["TRAPPIST-1 c", 0.0158],
  ["TRAPPIST-1 d", 0.02227],
  ["TRAPPIST-1 e", 0.02925],
  ["TRAPPIST-1 f", 0.03849],
  ["TRAPPIST-1 g", 0.04683],
  ["TRAPPIST-1 h", 0.06189],
]);

/** A system's planet as the system view marks it. */
export function markedIn(system: SystemSituation, name: string): PickedPlanet {
  const p = system.planets.find((planet) => planet.name === name);
  if (!p) throw new Error(`${name} isn't in ${system.host}'s system.`);
  return {
    name: p.name,
    starlight: p.starlight,
    temperature: system.temperature,
    place: p.place,
    clamped: system.clamped,
    radius: null,
    radiusCalculated: false,
    solar: system.host === "Sun",
  };
}

/** A planet picked on the chart, placed by the model from its starlight and star. */
export function picked(planet: Partial<PickedPlanet> & { starlight: number; temperature: number }) {
  return {
    name: "Planet",
    place: habitableZonePlace(planet.starlight, planet.temperature),
    clamped: habitableZoneFlux(planet.temperature).clamped,
    radius: null,
    radiusCalculated: false,
    solar: false,
    ...planet,
  } satisfies PickedPlanet;
}

type SizeCounts = Record<SizeClass, [total: number, conservative: number, optimistic: number]>;

/** Counts by size: each size's total, and how many lie in each zone. */
export function counts(bySize: SizeCounts): Counts {
  const sizes = Object.entries(bySize) as [SizeClass, [number, number, number]][];
  const sum = (k: 0 | 1 | 2) => sizes.reduce((n, [, c]) => n + c[k], 0);
  return {
    total: sum(0),
    conservative: sum(1),
    optimistic: sum(2),
    bySize: Object.fromEntries(
      sizes.map(([size, [total, conservative, optimistic]]) => [
        size,
        { total, conservative, optimistic },
      ]),
    ) as Counts["bySize"],
  };
}

/** A made-up chart of 1,000 planets: 60 in the optimistic zone, 18 of them rocky. */
export const CHART_COUNTS = counts({
  rocky: [150, 10, 18],
  between: [400, 14, 22],
  giant: [300, 4, 12],
  unmeasured: [150, 3, 8],
});

/** The chart's situation, with its counts, a box's, and a pick. */
export function chartSituation({
  selected = null,
  picks = [],
  box = null,
}: {
  selected?: Counts | null;
  picks?: PickedPlanet[];
  box?: Situation["box"];
} = {}): Situation {
  const census: Census = { ...CHART_COUNTS, clamped: 40, selected };
  return { view: "chart", census, box, picks, system: null };
}

/** The system view's situation, with the planets marked. */
export function systemSituation(system: SystemSituation, marked: string[] = []): Situation {
  return {
    view: "system",
    census: null,
    box: null,
    picks: marked.map((name) => markedIn(system, name)),
    system,
  };
}
