// The gulf between the Sun and another star, in the figures the scale instrument gives it:
// the star's distance in au (Earth–Sun distances), in kilometers, and as the years light takes
// to cross it. Each is computed from the distance the object's page uses (distanceOf, in
// lookup/summary.ts), and rounded to its uncertainty.

import {
  ASTRONOMICAL_UNIT,
  distanceFromParallax,
  fromMeasurement,
  roundToSignificant,
  roundToUncertainty,
  SPEED_OF_LIGHT,
  type Quantity,
} from "@arcosmos/astronomy";
import type { CatalogInfo } from "api/rpc";
import { groupThousands } from "#/components/apps/format";
import { distanceMeasurementOf, distanceSource } from "#/components/apps/lookup/summary";
import type { ObjectData } from "#/components/apps/lookup/types";
import { SOLAR_RADII_PER_AU } from "#/components/apps/sizes/article";

/** A star's distance from the Sun, as the gulf scene shows it. */
export interface Gulf {
  /** In solar radii, which places the star off the row. */
  radii: number;
  /** In au, rounded to its uncertainty: "268,551 ± 17". */
  au: string;
  /** In au without its uncertainty, as a count: "268,551". */
  auValue: string;
  /** In kilometers, rounded to its uncertainty, and in words: "40,174,600,000,000", "about 40 trillion". */
  km: string;
  kmWords: string;
  /** How many years light takes to cross it (its distance in light-years), and as printed. */
  years: number;
  yearsText: string;
  /** In light-years with its uncertainty: "4.24646 ± 0.00028". */
  lightYears: string;
  /** Where it comes from: "SIMBAD's parallax of 768.0665 ± 0.0499 mas". */
  source: string;
}

/** A quantity's value rounded to its uncertainty, with it and without; to three digits without one. */
function rounded(quantity: Quantity<string>) {
  const r = quantity.sigma ? roundToUncertainty(quantity.value, quantity.sigma) : null;
  if (!r) {
    const about = `about ${groupThousands(roundToSignificant(quantity.value))}`;
    return { text: about, value: about };
  }
  return {
    text: `${groupThousands(r.value)} ± ${groupThousands(r.error)}`,
    value: groupThousands(r.value),
  };
}

/** The names of large numbers, largest first. */
const LARGE: [number, string][] = [
  [1e12, "trillion"],
  [1e9, "billion"],
  [1e6, "million"],
];

/** A large number in words, to `digits` significant digits: 4.0175e13 as "about 40 trillion". */
export function largeInWords(value: number, digits = 2) {
  const [size, name] = LARGE.find(([s]) => value >= s) ?? [1, ""];
  const words = groupThousands(roundToSignificant(value / size, digits));
  return name ? `about ${words} ${name}` : `about ${words}`;
}

/** How long light takes to cross `au` astronomical units, in words: "8 minutes 19 seconds". */
export function lightTimeText(au: number) {
  const seconds = Math.round((au * ASTRONOMICAL_UNIT) / SPEED_OF_LIGHT);
  const unit = (n: number, name: string) => `${n} ${name}${n === 1 ? "" : "s"}`;
  if (seconds < 60) return unit(seconds, "second");
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    const rest = seconds % 60;
    return rest ? `${unit(minutes, "minute")} ${unit(rest, "second")}` : unit(minutes, "minute");
  }
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${unit(hours, "hour")} ${unit(rest, "minute")}` : unit(hours, "hour");
}

/**
 * A count in au, as the ruler shows it while it grows: "1.00", "12.4", "268,551". Two
 * decimals under 10, one under 100, then whole numbers.
 */
export function auCount(au: number) {
  if (au < 10) return au.toFixed(2);
  if (au < 100) return au.toFixed(1);
  return groupThousands(String(Math.round(au)));
}

/** A length in solar radii, in au. */
export const inAu = (radii: number) => radii / SOLAR_RADII_PER_AU;

/**
 * A star's distance from the Sun in the gulf scene's figures, from the distance its page
 * uses: a parallax at 5 sigma or better, or a published distance. Null without one.
 */
export function gulfOf(object: ObjectData, catalogs: CatalogInfo[]): Gulf | null {
  const m = distanceMeasurementOf(object);
  if (!m) return null;
  const quantity = fromMeasurement(m).symmetrized("larger");
  const distance = m.unit === "mas" ? distanceFromParallax(quantity.as("angle")) : quantity;
  const au = distance.to("au");
  const km = distance.to("km");
  const ly = distance.to("ly");
  const inLy = rounded(ly);
  return {
    radii: au.value * SOLAR_RADII_PER_AU,
    au: rounded(au).text,
    auValue: rounded(au).value,
    km: rounded(km).value,
    kmWords: largeInWords(km.value),
    years: ly.value,
    yearsText: inLy.value,
    lightYears: inLy.text,
    source: distanceSource(m, catalogs),
  };
}
