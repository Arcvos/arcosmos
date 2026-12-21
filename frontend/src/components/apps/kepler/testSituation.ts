// The Kepler instrument's situation, made by hand for the tests of its lab interface and of the
// labs that use it: the values the API gave on 2026-12-20, TRAPPIST-1's from the NASA Exoplanet
// Archive (Agol et al. 2021) and the Sun's planets' from the Solar System compilation (JPL).
import { NOMINAL_SOLAR_TEMPERATURE, q } from "@arcosmos/astronomy";
import type { Orbit, Situation } from "./lab";

const AGOL = "Agol et al. 2021";
const JPL_ORBITS = "JPL Solar System Dynamics, Approximate Positions of the Planets";
const JPL_PERIODS = "JPL Solar System Dynamics, Planetary Physical Parameters";

/** A TRAPPIST-1 planet: its distance in au and its year in days, each with its error. */
function trappist(label: string, au: [number, number], days: [number, number]): Orbit {
  return {
    id: `trappist-1-${label}`,
    name: `TRAPPIST-1 ${label}`,
    label,
    au: { value: au[0], error: au[1] },
    days: { value: days[0], error: days[1] },
    e: 0,
    published: { au: `${au[0]} ± ${au[1]} AU`, year: `${days[0]} ± ${days[1]} days` },
    sources: { au: AGOL, year: AGOL },
    catalog: "nasa-exoplanet-archive",
  };
}

const DAYS_PER_YEAR = q(1, "yr").to("d").value;

/** One of the Sun's planets: its distance in au and its year in years, published without errors. */
function solar(name: string, au: number, years: number, e: number): Orbit {
  return {
    id: name.toLowerCase(),
    name,
    label: name,
    au: { value: au, error: null },
    days: { value: years * DAYS_PER_YEAR, error: null },
    e,
    published: { au: `${au} AU`, year: `${years} years` },
    sources: { au: JPL_ORBITS, year: JPL_PERIODS },
    catalog: "solar-system",
  };
}

/** The page with TRAPPIST-1's seven planets, `marked` those on the plot (every one by default). */
export function shownSituation(marked?: string[]): Situation {
  const planets = [
    trappist("b", [0.01154, 0.0001], [1.510826, 0.000006]),
    trappist("c", [0.0158, 0.00013], [2.421937, 0.000018]),
    trappist("d", [0.02227, 0.00019], [4.049219, 0.000026]),
    // The archive's error on e's distance is ten times the paper's (0.00025): a typo, kept.
    trappist("e", [0.02925, 0.0025], [6.101013, 0.000035]),
    trappist("f", [0.03849, 0.00033], [9.20754, 0.000032]),
    trappist("g", [0.04683, 0.0004], [12.352446, 0.000054]),
    trappist("h", [0.06189, 0.00053], [18.772866, 0.000214]),
  ];
  return {
    host: {
      id: "45c376e5-bd41-4957-9346-764f9d48c18a",
      name: "TRAPPIST-1",
      mass: { value: 0.0898, error: 0.0023, published: "0.0898 ± 0.0023 Suns", source: AGOL },
      radius: { value: 0.1192, error: 0.0013 },
      temperature: 2566,
    },
    planets,
    sun: [
      solar("Mercury", 0.38709927, 0.2408467, 0.20563593),
      solar("Venus", 0.72333566, 0.61519726, 0.00677672),
      solar("Earth", 1.00000261, 1.0000174, 0.01671123),
      solar("Mars", 1.52371034, 1.8808476, 0.0933941),
      solar("Jupiter", 5.202887, 11.862615, 0.04838624),
      solar("Saturn", 9.53667594, 29.447498, 0.05386179),
      solar("Uranus", 19.18916464, 84.016846, 0.04725744),
      solar("Neptune", 30.06992276, 164.79132, 0.00859048),
    ],
    sunTemperature: NOMINAL_SOLAR_TEMPERATURE,
    marked: marked ?? planets.map((p) => p.label),
    daysPerYear: DAYS_PER_YEAR,
  };
}
