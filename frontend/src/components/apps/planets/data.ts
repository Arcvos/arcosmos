// The planets the instrument places: those of the NASA Exoplanet Archive's composite table
// (GET /exoplanets/all) with both a measured mass and a measured radius, and why each of the
// rest isn't placed. Values are kept as the archive publishes them, errors included; the
// densities are worked out from them with @arcosmos/astronomy, errors propagated to first
// order. Plain arrays, so the server can send them to the page.
import { q, unit } from "@arcosmos/astronomy";
import type { CatalogInfo } from "api/rpc";
import { NO_LIMIT, type Planets } from "#/components/apps/hz/planets";
import { compositionOf, type Composition } from "./models";

/**
 * Why a planet of the archive isn't placed, each counted under one reason: a limit first, then a
 * minimum mass, then a mass or a size worked out from the other, then neither given. LEFT_OUT
 * is the order a card lists them in.
 */
export type LeftOut = "limit" | "minimum" | "massFromSize" | "sizeFromMass" | "none";
export const LEFT_OUT: readonly LeftOut[] = [
  "massFromSize",
  "minimum",
  "sizeFromMass",
  "limit",
  "none",
];

/** Each reason, as a card's fact labels it and a sentence says it. */
export const LEFT_OUT_WORDS: Record<LeftOut, { label: string; text: string }> = {
  massFromSize: {
    label: "Mass from its size",
    text: "a measured size, but a mass the archive worked out from the size, not measured",
  },
  minimum: {
    label: "Minimum mass only",
    text: "only a minimum mass, from the star's wobble alone",
  },
  sizeFromMass: {
    label: "Size from its mass",
    text: "a measured mass, but a size the archive worked out from the mass, not measured",
  },
  limit: { label: "A limit only", text: "only an upper or lower limit on the mass or the size" },
  none: { label: "Neither given", text: "no mass or no size at all" },
};

/** The placed planets, a column per value, as the archive publishes them. */
export interface Placed {
  count: number;
  name: string[];
  /** The planet's Arcosmos object id, null where none is linked. */
  id: (string | null)[];
  host: (string | null)[];
  /** Earth masses. */
  mass: number[];
  /** The upper error (>= 0) and the lower (<= 0), as published; null where none is given. */
  massPlus: (number | null)[];
  massMinus: (number | null)[];
  /** Earth radii. */
  radius: number[];
  radiusPlus: (number | null)[];
  radiusMinus: (number | null)[];
  /** How it was found, in GET /exoplanets's words (`transit`). */
  method: (string | null)[];
  year: (number | null)[];
}

/** Every planet of the archive, sorted: those placed, and how many of the rest for each reason. */
export interface Selected {
  /** The archive's planets. */
  total: number;
  placed: Placed;
  left: Record<LeftOut, number>;
  /** The archive's release, license and citation. */
  catalogs: CatalogInfo[];
}

const finite = (value: number) => (Number.isFinite(value) ? value : null);

/** The planets with a measured mass and radius, and why the others aren't. */
export function selectPlanets(planets: Planets): Selected {
  const { mass, radius } = planets.values;
  const placed: Placed = {
    count: 0,
    name: [],
    id: [],
    host: [],
    mass: [],
    massPlus: [],
    massMinus: [],
    radius: [],
    radiusPlus: [],
    radiusMinus: [],
    method: [],
    year: [],
  };
  const left: Record<LeftOut, number> = {
    limit: 0,
    minimum: 0,
    massFromSize: 0,
    sizeFromMass: 0,
    none: 0,
  };
  for (let row = 0; row < planets.count; row++) {
    const m = mass.value[row];
    const r = radius.value[row];
    const basis = planets.massBasis[row];
    const sizeMeasured = r > 0 && radius.limit[row] === NO_LIMIT && !radius.calculated[row];
    // A true mass, from a paper: not a minimum (M sin i), nor the archive's from the size.
    const massMeasured =
      m > 0 && mass.limit[row] === NO_LIMIT && !mass.calculated[row] && basis === "mass";
    if (sizeMeasured && massMeasured) {
      placed.count++;
      placed.name.push(planets.name[row]);
      placed.id.push(planets.id[row]);
      placed.host.push(planets.hostName[row]);
      placed.mass.push(m);
      placed.massPlus.push(finite(mass.plus[row]));
      placed.massMinus.push(finite(mass.minus[row]));
      placed.radius.push(r);
      placed.radiusPlus.push(finite(radius.plus[row]));
      placed.radiusMinus.push(finite(radius.minus[row]));
      placed.method.push(planets.method[row]);
      placed.year.push(planets.year[row]);
    } else if (
      (r > 0 && radius.limit[row] !== NO_LIMIT) ||
      (m > 0 && mass.limit[row] !== NO_LIMIT)
    ) {
      left.limit++;
    } else if (m > 0 && basis === "msini") {
      left.minimum++;
    } else if (sizeMeasured && m > 0) {
      left.massFromSize++;
    } else if (massMeasured && r > 0) {
      left.sizeFromMass++;
    } else {
      left.none++;
    }
  }
  // The stream also names the catalogs of the hosts' distances, which this chart doesn't use.
  const catalogs = planets.catalogs.filter((c) => c.id === "nasa-exoplanet-archive");
  return { total: planets.count, placed, left, catalogs };
}

/** A value as published: its errors as the archive gives them, null where none is. */
export interface Published {
  value: number;
  plus: number | null;
  minus: number | null;
}

/** A worked-out value with its one-sigma error, null where an input has none. */
export interface Known {
  value: number;
  error: number | null;
}

/** A published value as a quantity, its error read as the API reads one: the larger side, a zero none. */
function quantityOf(p: Published, unitName: "M_earth" | "R_earth") {
  let sigma: number | null = null;
  if (p.plus !== null && p.minus !== null) {
    try {
      sigma = q(p.value, unitName, {
        uncertainty: { kind: "asymmetric", plus: p.plus, minus: p.minus },
      }).symmetrized("larger").sigma;
    } catch {
      // Errors with the wrong signs, which the archive doesn't give: read as none.
      sigma = null;
    }
  }
  return sigma !== null && sigma > 0 ? q(p.value, unitName, { sigma }) : q(p.value, unitName);
}

/** The volume of a sphere one Earth radius wide, as a quantity: 4/3 π R⊕³. */
const SPHERE = (4 / 3) * Math.PI;

/** Earth's density as the chart's unit: one Earth mass in a sphere of Earth's radius, g/cm³. */
export const EARTH_DENSITY = q(1, "M_earth")
  .div(q(1, "R_earth").pow(3).times(SPHERE))
  .to("g/cm^3").value;

/**
 * Jupiter's mean radius, km: the radius of a sphere of its volume (Archinal et al. 2018, Table 4,
 * as the Solar System compilation holds it). Its spin flattens it, so its equatorial radius, the
 * IAU's nominal one (R_jup), is 2.3% larger and would give it 7% more volume: about 1,410 Earths
 * and 1.24 g/cm³, where NASA's fact sheet gives 1,321 and 1.326.
 */
export const JUPITER_MEAN_RADIUS_KM = 69_911;

/**
 * Jupiter in the chart's units, Earth's: the IAU's nominal mass, as the archive converts it, and
 * its mean radius, since the chart works out volumes and densities from it, over Earth's nominal
 * radius, the unit the archive gives planets' radii in. Its equatorial radius is `equatorial`.
 */
export const JUPITER = {
  mass: unit("M_jup").to(unit("M_earth")),
  radius: q(JUPITER_MEAN_RADIUS_KM, "km").to("R_earth").value,
  equatorial: unit("R_jup").to(unit("R_earth")),
};

/** A density, in Earth's (mass ÷ radius³, in Earth's units) and in g/cm³. */
export interface Density {
  earths: Known;
  gcm3: Known;
}

/** A planet's density from its mass and radius as published, its error propagated. */
export function densityOf(mass: Published, radius: Published): Density {
  const m = quantityOf(mass, "M_earth");
  const r = quantityOf(radius, "R_earth");
  const earths = m.div(r.pow(3));
  const gcm3 = m.div(r.pow(3).times(SPHERE)).to("g/cm^3");
  return {
    earths: { value: earths.value, error: earths.sigma },
    gcm3: { value: gcm3.value, error: gcm3.sigma },
  };
}

/** A placed planet, as a card shows it and a question checks it. */
export interface PlanetFacts {
  /** Its place in the placed columns. */
  index: number;
  name: string;
  id: string | null;
  host: string | null;
  mass: Published;
  radius: Published;
  density: Density;
  /** What the models allow it to be made of, by its mass and radius as published. */
  composition: Composition | null;
  method: string | null;
  year: number | null;
}

/** The facts of the placed planet at an index. */
export function factsOf(placed: Placed, index: number): PlanetFacts {
  const mass = {
    value: placed.mass[index],
    plus: placed.massPlus[index],
    minus: placed.massMinus[index],
  };
  const radius = {
    value: placed.radius[index],
    plus: placed.radiusPlus[index],
    minus: placed.radiusMinus[index],
  };
  return {
    index,
    name: placed.name[index],
    id: placed.id[index],
    host: placed.host[index],
    mass,
    radius,
    density: densityOf(mass, radius),
    composition: compositionOf(mass.value, radius.value),
    method: placed.method[index],
    year: placed.year[index],
  };
}

/** The placed planet a name names, exactly as the archive writes it; -1 for none. */
export function indexOfName(placed: Placed, name: string) {
  return placed.name.indexOf(name);
}
