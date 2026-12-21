// The planets instrument's situation, made by hand for the tests of its lab interface and of
// the labs that use it: real planets as the NASA Exoplanet Archive gave them through
// GET /exoplanets/all on 2026-12-20, and how many of the archive's planets were left out then,
// and why. The chart had 1,604 planets that day; these are a few of them.
import type { LeftOut, Placed, Selected } from "./data";
import { baseSituation, withStep, type PlanetsState, type Situation } from "./lab";

type Row = [
  name: string,
  id: string,
  host: string,
  mass: [number, number, number],
  radius: [number, number, number],
  method: string,
  year: number,
];

/** Each planet's mass and radius (Earth's) with their upper and lower errors, as published. */
export const TEST_PLANETS: Row[] = [
  [
    "55 Cnc e",
    "c1a471a4-6d0f-404b-b6aa-5acaf1e8b2c4",
    "55 Cnc",
    [7.99, 0.32, -0.33],
    [1.875, 0.029, -0.029],
    "radial_velocity",
    2004,
  ],
  [
    "GJ 1214 b",
    "e1d9da2d-82a7-41a4-adc4-2e0f0c74c725",
    "GJ 1214",
    [8.41, 0.36, -0.35],
    [2.733, 0.033, -0.031],
    "transit",
    2009,
  ],
  [
    "GJ 486 b",
    "41dcaa6c-e9b4-4018-9723-30627e57d490",
    "GJ 486",
    [2.77, 0.076, -0.073],
    [1.289, 0.019, -0.014],
    "radial_velocity",
    2021,
  ],
  [
    "HD 189733 b",
    "9a3cf2cc-2584-4712-82c5-8de3364b212f",
    "HD 189733",
    [359.1479, 25.4264, -25.4264],
    [12.66617, 0.11209, -0.11209],
    "radial_velocity",
    2005,
  ],
  [
    "HD 209458 b",
    "c873a8df-f26f-441b-a648-63a68a318ee8",
    "HD 209458",
    [232.0159, 12.7132, -12.7132],
    [15.58051, 0.22418, -0.22418],
    "radial_velocity",
    1999,
  ],
  [
    "K2-292 b",
    "2b34d4b4-8256-4f9c-b63a-8b0aeb9811fc",
    "K2-292",
    [24.5, 4.4, -4.4],
    [2.63, 0.11, -0.1],
    "transit",
    2019,
  ],
  [
    "Kepler-10 b",
    "8982bbbd-95dc-4be2-b916-1485183e38ba",
    "Kepler-10",
    [3.24, 0.32, -0.32],
    [1.47, 0.03, -0.02],
    "transit",
    2011,
  ],
  [
    "Kepler-10 c",
    "9a5fd652-85cd-4b99-96c3-f22fce71a124",
    "Kepler-10",
    [11.29, 1.24, -1.24],
    [2.355, 0.022, -0.022],
    "transit",
    2011,
  ],
  [
    "Kepler-11 e",
    "43aab476-b839-4ccb-bae4-8a4ce510ce91",
    "Kepler-11",
    [8, 1.5, -2.1],
    [4.19, 0.07, -0.09],
    "transit",
    2010,
  ],
  [
    "Kepler-26 b",
    "da6f251c-e32b-44b9-a8bd-4da1dbabaa2a",
    "Kepler-26",
    [5.12, 0.65, -0.61],
    [2.78, 0.11, -0.11],
    "transit",
    2011,
  ],
  // Denser than pure iron as published, as 30 of the chart's planets were on 2026-12-20.
  [
    "Kepler-415 b",
    "211afb3c-c784-4f58-926d-c122802b6ef0",
    "Kepler-415",
    [119.9, 102.1, -87.4],
    [1.21, 0.13, -0.1],
    "transit",
    2014,
  ],
  [
    "Kepler-51 b",
    "b940ffc0-cfb8-4446-a457-a358d9f199b7",
    "Kepler-51",
    [2.1, 1.5, -0.8],
    [7.1, 0.3, -0.3],
    "transit",
    2012,
  ],
  [
    "Kepler-93 b",
    "ae961590-17f4-4bbd-8997-d7a78b984f2c",
    "Kepler-93",
    [4.66, 0.53, -0.53],
    [1.478, 0.019, -0.019],
    "transit",
    2014,
  ],
  [
    "TOI-270 d",
    "5b4f3f09-da4c-483a-9840-2c1bb872fed9",
    "TOI-270",
    [4.2, 0.16, -0.16],
    [2, 0.05, -0.05],
    "transit",
    2019,
  ],
  [
    "TRAPPIST-1 e",
    "53478d5d-cf5a-459d-aad2-829131ba5424",
    "TRAPPIST-1",
    [0.692, 0.022, -0.022],
    [0.92, 0.013, -0.012],
    "transit",
    2017,
  ],
  [
    "WASP-17 b",
    "080c1d1c-1657-4df2-a6e4-f693d0d4653a",
    "WASP-17",
    [247.9074, 73.1009, -73.1009],
    [20.96083, 2.69016, -2.69016],
    "transit",
    2009,
  ],
];

/** How many of the archive's 6,464 planets were left out on 2026-12-20, for each reason. */
export const TEST_LEFT: Record<LeftOut, number> = {
  massFromSize: 3032,
  minimum: 892,
  sizeFromMass: 664,
  limit: 241,
  none: 31,
};

/** The test planets as the server sends them. */
export function testSelected(): Selected {
  const placed: Placed = {
    count: TEST_PLANETS.length,
    name: TEST_PLANETS.map((p) => p[0]),
    id: TEST_PLANETS.map((p) => p[1]),
    host: TEST_PLANETS.map((p) => p[2]),
    mass: TEST_PLANETS.map((p) => p[3][0]),
    massPlus: TEST_PLANETS.map((p) => p[3][1]),
    massMinus: TEST_PLANETS.map((p) => p[3][2]),
    radius: TEST_PLANETS.map((p) => p[4][0]),
    radiusPlus: TEST_PLANETS.map((p) => p[4][1]),
    radiusMinus: TEST_PLANETS.map((p) => p[4][2]),
    method: TEST_PLANETS.map((p) => p[5]),
    year: TEST_PLANETS.map((p) => p[6]),
  };
  const left = Object.values(TEST_LEFT).reduce((sum, n) => sum + n, 0);
  return { total: placed.count + left, placed, left: TEST_LEFT, catalogs: [] };
}

/** The situation a step's state gives, with the test planets, nothing picked or marked. */
export function testSituation(state: PlanetsState = {}): Situation {
  return withStep(baseSituation(testSelected()), state);
}

/** The same, with planets picked and marked by name. */
export function testSituationWith(
  state: PlanetsState,
  { picked, marked = [] }: { picked?: string; marked?: string[] },
): Situation {
  const s = testSituation(state);
  const named = (name: string) => {
    if (name === "Earth") return s.earth;
    if (name === "Jupiter") return s.jupiter;
    const p = s.planets.find((q) => q.name === name);
    if (!p) throw new Error(`No test planet ${name}.`);
    return p;
  };
  return { ...s, picked: picked ? named(picked) : null, marked: marked.map(named) };
}
