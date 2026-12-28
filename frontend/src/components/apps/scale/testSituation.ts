// The scale instrument's situation, made by hand for the tests of its lab interface and of the
// labs that use it: the values the page drew on 2026-12-19.
import { NOMINAL_JUPITER_RADIUS } from "@arcosmos/astronomy";
import { SOLAR_RADIUS_KM } from "#/components/apps/sizes/radius";
import { GALAXY_LY } from "./finale";
import type { ScaleBody, Situation } from "./lab";

const body = (
  name: string,
  radius: number,
  across: string,
  distance: ScaleBody["distance"] = null,
  error: number | null = null,
): ScaleBody => ({ name, radius, volumeRadius: radius, flattening: 0, error, across, distance });

/** One of the Sun's planets, by its equatorial and polar radii, km (Archinal et al. 2018). */
const planet = (name: string, equatorial: number, polar: number, across: string): ScaleBody => ({
  ...body(name, equatorial / SOLAR_RADIUS_KM, across),
  volumeRadius: Math.cbrt(equatorial ** 2 * polar) / SOLAR_RADIUS_KM,
  flattening: 1 - polar / equatorial,
});

const AU_KM = 149.6e6;

/** The page with everything loaded, and `change` made to it. */
export function shownSituation(change: Partial<Situation> = {}): Situation {
  return {
    bodies: {
      Earth: planet("Earth", 6378.1366, 6356.7519, "about 12,760 km"),
      Jupiter: planet("Jupiter", NOMINAL_JUPITER_RADIUS / 1000, 66_854, "about 143,000 km"),
      Sun: body("Sun", 1, "1.391 million km"),
      Arcturus: body(
        "Arcturus",
        25.36,
        "about 35.3 million km",
        { value: 36.7, error: 0.2 },
        0.011,
      ),
      Betelgeuse: body("Betelgeuse", 788, "about 1.1 billion km", { value: 562, error: 39 }, 0.069),
      "Proxima Centauri": body("Proxima Centauri", 0.1542, "about 215,000 km", {
        value: 4.2465,
        error: 0.0003,
      }),
    },
    orbits: [
      ["Mercury", 0.387],
      ["Venus", 0.723],
      ["Earth", 1],
      ["Mars", 1.524],
      ["Jupiter", 5.203],
      ["Saturn", 9.537],
      ["Uranus", 19.19],
      ["Neptune", 30.07],
    ].map(([name, au]) => ({ name: String(name), km: Number(au) * AU_KM })),
    galaxy: GALAXY_LY,
    picked: null,
    year: 2026,
    ...change,
  };
}
