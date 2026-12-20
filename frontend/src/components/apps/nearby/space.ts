// Places among the nearby stars, for every app that draws or asks for them: parsecs from the
// Sun on galactic axes, so the galactic plane lies level, worked out from a position on the
// sky and a distance, and back again for the API.
import { frameRotation, unit } from "@arcosmos/astronomy";

export type Vec3 = [number, number, number];

/** Light years in a parsec, as @arcosmos/astronomy defines both (IAU 2015 B2, and c times a Julian year). */
export const LY_PER_PC = unit("pc").to(unit("ly"));

/**
 * ICRS to galactic coordinates: Astropy's rotation, as @arcosmos/astronomy turns a SkyCoord.
 * x points to the galactic center, y along the Sun's orbit, z to the north galactic pole.
 * The octree's stars are placed by the same rotation (gaia_octree.py, from Astropy).
 */
const ICRS_TO_GALACTIC = frameRotation("icrs", "galactic");

/** A star's place relative to the Sun, in parsecs, galactic axes. The Sun has no position: it's the origin. */
export function heliocentric(
  position: { ra: number; dec: number } | null,
  distancePc: number,
): Vec3 {
  if (!position) return [0, 0, 0];
  const ra = (position.ra * Math.PI) / 180;
  const dec = (position.dec * Math.PI) / 180;
  return galactic(
    distancePc * Math.cos(dec) * Math.cos(ra),
    distancePc * Math.cos(dec) * Math.sin(ra),
    distancePc * Math.sin(dec),
  );
}

/** A heliocentric ICRS cartesian place (x toward RA 0, z toward the pole), on galactic axes. */
export function galactic(x: number, y: number, z: number): Vec3 {
  const [a, b, c] = ICRS_TO_GALACTIC;
  return [
    a[0] * x + a[1] * y + a[2] * z,
    b[0] * x + b[1] * y + b[2] * z,
    c[0] * x + c[1] * y + c[2] * z,
  ];
}

/**
 * A place relative to the Sun, in parsecs on galactic axes, as a position on the sky (ICRS,
 * degrees, right ascension from 0 up to 360) and a distance from the Sun: heliocentric's
 * inverse. The rotation's inverse is its transpose.
 */
export function icrsOf(p: Vec3): { ra: number; dec: number; distancePc: number } {
  const [a, b, c] = ICRS_TO_GALACTIC;
  const x = a[0] * p[0] + b[0] * p[1] + c[0] * p[2];
  const y = a[1] * p[0] + b[1] * p[1] + c[1] * p[2];
  const z = a[2] * p[0] + b[2] * p[1] + c[2] * p[2];
  const distancePc = Math.hypot(x, y, z);
  if (distancePc === 0) return { ra: 0, dec: 0, distancePc };
  const ra = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  const dec = (Math.asin(Math.min(1, Math.max(-1, z / distancePc))) * 180) / Math.PI;
  return { ra, dec, distancePc };
}

/** A sphere of space: its center, parsecs on galactic axes, and its radius. */
export interface Sphere {
  center: Vec3;
  radius: number;
}

/**
 * The query GET /sky/nearby takes for a sphere: the point in ICRS degrees and its distance
 * from the Sun, and the radius, each written out to well below a star's own uncertainty.
 */
export function sphereQuery(sphere: Sphere, sun: Vec3) {
  const { ra, dec, distancePc } = icrsOf([
    sphere.center[0] - sun[0],
    sphere.center[1] - sun[1],
    sphere.center[2] - sun[2],
  ]);
  return {
    ra: ra.toFixed(6),
    dec: dec.toFixed(6),
    distance: `${Math.max(distancePc, 0).toFixed(4)} pc`,
    radius: `${sphere.radius.toFixed(3)} pc`,
  };
}
