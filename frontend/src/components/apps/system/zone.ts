// The habitable zone in the system viewer: which of the host's values it's drawn from, the
// star a reader can put in the host's place, and where each planet sits against it. The
// model is @arcosmos/astronomy's (Kopparapu et al. 2014), so a ring drawn here and an answer
// a lab checks agree. Nothing computed here is printed as a measurement: the zone is a
// model's, and its numbers are printed to three significant digits after "≈".
import {
  habitableZone,
  habitableZonePlace,
  q,
  type HabitableZone,
  type HabitableZoneLimit,
  type HabitableZonePlace,
} from "@arcosmos/astronomy";
import type { Measurement } from "api/rpc";
import type { MainSequenceStar } from "./main-sequence";

const ARCHIVE = "nasa-exoplanet-archive";

/** A measurement's value in another unit, or null when it has no usable one. */
export function inUnit(m: Measurement | undefined, unit: string): number | null {
  if (!m || typeof m.value !== "number" || !Number.isFinite(m.value) || m.limit || !m.unit) {
    return null;
  }
  try {
    const value = q(m.value, m.unit).to(unit).value;
    return Number.isFinite(value) ? value : null;
  } catch {
    // A unit this quantity can't be converted from: not a value to draw with.
    return null;
  }
}

/** A host's value of one of these quantities in `unit`, the archive's first, else the first listed. */
function hostValue(measurements: Measurement[], quantities: string[], unit: string) {
  const usable = measurements.flatMap((m) => {
    if (!quantities.includes(m.quantity)) return [];
    const value = inUnit(m, unit);
    return value !== null && value > 0 ? [{ value, measurement: m }] : [];
  });
  return usable.find((u) => u.measurement.source.catalog === ARCHIVE) ?? usable[0] ?? null;
}

/** The star a zone is drawn for: the host as measured, or a main-sequence star in its place. */
export type ZoneStar =
  | {
      kind: "host";
      /** L_sun. */
      luminosity: number;
      /** K. */
      temperature: number;
      from: { luminosity: Measurement; temperature: Measurement };
    }
  | { kind: "whatIf"; luminosity: number; temperature: number; from: MainSequenceStar };

/**
 * The host as the zone needs it: a luminosity (log10(L_sun), L_sun or W) and an effective
 * temperature, the archive's first, since its planets' orbits go with its values. Null when
 * either is missing, a limit, or not positive. Model estimates (`_estimated`) never count.
 */
export function hostStar(measurements: Measurement[]): ZoneStar | null {
  const luminosity = hostValue(measurements, ["log_luminosity", "luminosity"], "L_sun");
  const temperature = hostValue(measurements, ["effective_temperature"], "K");
  if (!luminosity || !temperature) return null;
  return {
    kind: "host",
    luminosity: luminosity.value,
    temperature: temperature.value,
    from: { luminosity: luminosity.measurement, temperature: temperature.measurement },
  };
}

/** A main-sequence star put in the host's place. */
export function whatIfStar(row: MainSequenceStar): ZoneStar {
  return {
    kind: "whatIf",
    luminosity: 10 ** row.logLuminosity,
    temperature: row.temperature,
    from: row,
  };
}

/** The star's habitable zone, for an Earth-mass planet. */
export function zoneOf(star: ZoneStar): HabitableZone {
  return habitableZone(star.temperature, star.luminosity);
}

/** A zone's four edges in au, innermost first. */
export function edgesOf(zone: HabitableZone): number[] {
  const { recentVenus, runawayGreenhouse, maximumGreenhouse, earlyMars } = zone.distance;
  return [recentVenus, runawayGreenhouse, maximumGreenhouse, earlyMars];
}

/** Where a planet receiving some starlight sits, and that starlight in S_earth. */
export interface Placed {
  starlight: number;
  place: HabitableZonePlace;
}

/** A planet against the star's zone, by L / a², with its closest and farthest points. */
export interface PlanetPlace extends Placed {
  /** At closest and farthest approach; null for a circular orbit. */
  swing: { closest: Placed; farthest: Placed } | null;
}

/**
 * Where a planet with this orbit (au, eccentricity) sits against the star's zone, by the
 * starlight L / a² it gets at its mean distance, and at its closest and farthest when the
 * orbit isn't a circle. That is what the diagram draws; the archive's published insolation
 * comes from each paper's own luminosity and orbit, so it can differ.
 */
export function planetPlace(star: ZoneStar, a: number, e: number): PlanetPlace {
  const at = (distance: number): Placed => {
    const starlight = star.luminosity / distance ** 2;
    return { starlight, place: habitableZonePlace(starlight, star.temperature) };
  };
  return {
    ...at(a),
    swing: e > 0 ? { closest: at(a * (1 - e)), farthest: at(a * (1 + e)) } : null,
  };
}

/** How far the archive's insolation may stray from L / a² before the card shows both. */
export const INSOLATION_TOLERANCE = 0.2;

/** Whether a published insolation differs from L / a² by more than INSOLATION_TOLERANCE. */
export function insolationDiffers(published: number, computed: number) {
  return Math.abs(published - computed) > INSOLATION_TOLERANCE * computed;
}

/** Whether a place is inside the conservative zone, or inside the optimistic one at all. */
export function inZone(place: HabitableZonePlace, model: "conservative" | "optimistic") {
  return model === "conservative"
    ? place === "conservative"
    : place !== "interior" && place !== "exterior";
}

/** A place in words, for the card and the notes. */
export const PLACE_LABELS: Record<HabitableZonePlace, string> = {
  interior: "Inside the zone: too much starlight",
  optimisticInner: "Optimistic zone, inner part",
  conservative: "Conservative zone",
  optimisticOuter: "Optimistic zone, outer part",
  exterior: "Beyond the zone: too little starlight",
};

/** The edges' names, as the paper gives them. */
export const LIMIT_LABELS: Record<HabitableZoneLimit, string> = {
  recentVenus: "Recent Venus",
  runawayGreenhouse: "Runaway greenhouse",
  maximumGreenhouse: "Maximum greenhouse",
  earlyMars: "Early Mars",
};

/** An orbit of another system, drawn over this one at the same scale. */
export interface OverlayOrbit {
  id: string;
  name: string;
  /** Semi-major axis, au. */
  a: number;
  e: number;
}

/**
 * Which of the Sun's planets to draw over a system reaching `reach` au: those whose orbits
 * fit inside it, and the next one out, so there is always one to compare with. TRAPPIST-1
 * gets Mercury alone, around the whole system.
 */
export function solarOverlay(orbits: OverlayOrbit[], reach: number): OverlayOrbit[] {
  const sorted = [...orbits].sort((x, y) => x.a - y.a);
  const inside = sorted.filter((o) => o.a * (1 + o.e) <= reach);
  const next = sorted.find((o) => o.a * (1 + o.e) > reach);
  return next ? [...inside, next] : inside;
}
