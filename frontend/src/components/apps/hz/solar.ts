// The Sun's planets on the chart, for comparison: each at the starlight the Sun's nominal
// luminosity gives its orbit (L / a², so Earth is 1 by construction), at the Sun's nominal
// temperature. Both are the Solar System compilation's (IAU 2015 Resolution B3; JPL's
// elements), as GET /objects/Sun/system gives them, and the zone is the one the chart draws.
import { habitableZonePlace, type HabitableZonePlace } from "@arcosmos/astronomy";
import type { FoundSystem } from "#/server/system-answer";
import { diagramPlanet } from "#/components/apps/system/orbits";
import { hostStar } from "#/components/apps/system/zone";
import type { SolarMark } from "./HzChart";

export interface SolarPlanet extends SolarMark {
  /** Semi-major axis, AU. */
  a: number;
  /** L / a², S⊕. */
  starlight: number;
  /** The Sun's nominal temperature, K. */
  temperature: number;
  /** The Sun's nominal luminosity, L☉. */
  luminosity: number;
  place: HabitableZonePlace;
  /** Mean radius, Earth radii, as the compilation gives it; null where none is. */
  radius: number | null;
}

/** The Sun's planets as the chart marks them; none where the Sun's system or values are missing. */
export function solarPlanets(sun: FoundSystem | { error: unknown }): SolarPlanet[] {
  if ("error" in sun) return [];
  const host = sun.data.stars.find((s) => s.planets.length > 0);
  const star = host && hostStar(host.measurements);
  if (!host || !star) return [];
  return host.planets.flatMap((p) => {
    const d = diagramPlanet(p);
    if (!d) return [];
    const starlight = star.luminosity / d.a ** 2;
    return [
      {
        id: d.id,
        label: d.name,
        x: Math.log10(starlight),
        y: star.temperature,
        a: d.a,
        starlight,
        temperature: star.temperature,
        luminosity: star.luminosity,
        place: habitableZonePlace(starlight, star.temperature),
        radius: d.radius,
      },
    ];
  });
}
