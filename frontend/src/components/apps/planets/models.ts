// What planets of one material would be, by mass: the radius models give a planet made only of
// iron, only of rock, only of water, or of cold hydrogen, and of rock and iron in Earth's
// proportions. They are published tables, read here as their authors give them: Zeng et al.
// 2019 (PNAS 116, 9723), whose tables are at https://lweb.cfa.harvard.edu/~lzeng/planetmodels.html,
// and the cold hydrogen isentrope of Becker et al. 2014 (ApJS 215, 21), as Zeng tabulates it.
// Masses and radii are in Earth's, as the tables give them. Nothing is extrapolated past a
// table's ends; sorting a planet by the curves leans on a table's last radius only where the
// answer can't depend on what lies past it (compositionOf).

/** A model's mass–radius curve: [mass, radius] in Earth's units, lightest first. */
export type Curve = readonly (readonly [mass: number, radius: number])[];

/** The models drawn, densest first. */
export type ModelId = "iron" | "earthLike" | "rock" | "water" | "hydrogen";
export const MODEL_IDS: readonly ModelId[] = ["iron", "earthLike", "rock", "water", "hydrogen"];

export interface Model {
  /** Its name on the drawing. */
  label: string;
  /** What the planet is made of, as a sentence says it. */
  made: string;
  curve: Curve;
  /** Where the table comes from. */
  source: string;
}

const ZENG = "Zeng et al. 2019, PNAS 116, 9723";

/** Pure iron (100% Fe), Zeng et al. 2019 (table 1 of the page above). */
const IRON: Curve = [
  [0.0021, 0.1175],
  [0.0029, 0.1314],
  [0.0041, 0.1469],
  [0.0057, 0.1641],
  [0.008, 0.1832],
  [0.0111, 0.2041],
  [0.0154, 0.2272],
  [0.0213, 0.2525],
  [0.0293, 0.2801],
  [0.0401, 0.31],
  [0.0546, 0.3422],
  [0.0739, 0.3768],
  [0.0993, 0.4138],
  [0.1326, 0.4529],
  [0.1758, 0.4943],
  [0.2313, 0.5376],
  [0.3023, 0.5828],
  [0.3921, 0.6297],
  [0.5051, 0.6781],
  [0.6462, 0.7279],
  [0.8212, 0.7789],
  [1.0371, 0.831],
  [1.3018, 0.884],
  [1.625, 0.9377],
  [2.0176, 0.9922],
  [2.4927, 1.0471],
  [3.0655, 1.1025],
  [3.7538, 1.1582],
  [4.5782, 1.2142],
  [5.5631, 1.2705],
  [6.7367, 1.3269],
  [8.1322, 1.3834],
  [9.7879, 1.44],
  [11.7489, 1.4966],
  [14.0676, 1.5532],
  [16.805, 1.6099],
  [20.0062, 1.666],
  [23.7165, 1.7209],
  [28.0181, 1.7747],
  [33.0006, 1.8275],
  [38.7619, 1.8791],
  [45.4074, 1.9294],
  [53.0498, 1.9785],
  [61.8097, 2.026],
  [71.8161, 2.0719],
  [83.2082, 2.116],
  [96.1382, 2.1581],
  [110.7759, 2.1982],
  [127.3145, 2.2361],
];

/** Earth-like rock: 32.5% iron and 67.5% rock (MgSiO₃) by mass, Zeng et al. 2019 (table 1 of the page above). */
const EARTH_LIKE: Curve = [
  [0.003, 0.1648],
  [0.0042, 0.1831],
  [0.0059, 0.2036],
  [0.0082, 0.2267],
  [0.0114, 0.2524],
  [0.0159, 0.281],
  [0.0221, 0.3128],
  [0.0306, 0.3476],
  [0.042, 0.3854],
  [0.0575, 0.4265],
  [0.0779, 0.4697],
  [0.1046, 0.515],
  [0.1393, 0.5625],
  [0.1831, 0.61],
  [0.2402, 0.6608],
  [0.3142, 0.715],
  [0.4093, 0.7725],
  [0.5304, 0.833],
  [0.6835, 0.8964],
  [0.8756, 0.9625],
  [1.115, 1.0309],
  [1.4114, 1.1015],
  [1.7763, 1.1741],
  [2.2233, 1.2485],
  [2.7682, 1.3245],
  [3.4297, 1.4019],
  [4.2296, 1.4806],
  [5.1932, 1.5604],
  [6.3505, 1.6412],
  [7.7363, 1.7228],
  [9.3912, 1.8052],
  [11.3628, 1.8883],
  [13.7066, 1.9719],
  [16.487, 2.0559],
  [19.7797, 2.1404],
  [23.6585, 2.2246],
  [28.152, 2.3063],
  [33.3138, 2.3848],
  [39.2487, 2.4602],
  [46.0693, 2.5325],
  [53.8965, 2.6019],
  [62.8692, 2.6683],
  [73.1339, 2.7319],
  [84.8337, 2.7924],
  [98.1197, 2.8497],
  [113.1545, 2.9034],
  [130.1162, 2.9536],
  [149.2054, 3.0002],
  [170.6534, 3.0431],
];

/** Pure rock (100% MgSiO₃), Zeng et al. 2019 (table 1 of the page above). */
const ROCK: Curve = [
  [0.0094, 0.2533],
  [0.0133, 0.2831],
  [0.0188, 0.3167],
  [0.0263, 0.3533],
  [0.0363, 0.3926],
  [0.0502, 0.436],
  [0.0668, 0.4778],
  [0.0883, 0.5214],
  [0.1151, 0.5659],
  [0.1453, 0.6064],
  [0.1882, 0.6542],
  [0.2467, 0.7083],
  [0.3252, 0.7682],
  [0.4289, 0.8332],
  [0.5643, 0.9031],
  [0.7393, 0.9772],
  [0.9634, 1.0552],
  [1.2479, 1.1368],
  [1.6061, 1.2214],
  [2.0541, 1.3089],
  [2.6105, 1.3987],
  [3.2973, 1.4906],
  [4.1404, 1.5844],
  [5.1702, 1.6797],
  [6.422, 1.7763],
  [7.9376, 1.8739],
  [9.7656, 1.9725],
  [11.9628, 2.0718],
  [14.5957, 2.1716],
  [17.7419, 2.2719],
  [21.4589, 2.3716],
  [25.6899, 2.4665],
  [30.5051, 2.5564],
  [35.9972, 2.642],
  [42.2655, 2.7237],
  [49.4164, 2.8016],
  [57.5637, 2.8759],
  [66.8285, 2.9467],
  [77.339, 3.0138],
  [89.2314, 3.0774],
  [102.6513, 3.1372],
  [117.7562, 3.1933],
  [134.7189, 3.2455],
  [153.7329, 3.2941],
  [175.0178, 3.3389],
  [198.8262, 3.3801],
  [225.4501, 3.4179],
  [255.228, 3.4524],
  [288.5492, 3.484],
  [325.857, 3.5128],
  [367.6497, 3.539],
  [414.4773, 3.5629],
  [466.9373, 3.5847],
  [525.6648, 3.6044],
  [591.3243, 3.6222],
  [664.5985, 3.6379],
];

/**
 * Pure water (100% H₂O) at 300 K, its radius taken where the pressure of its steam falls to
 * 1 millibar, the level a transit sees: Zeng et al. 2019's tables of volatiles. A hotter
 * water world is wider (their 500 to 1000 K tables).
 */
const WATER: Curve = [
  [0.047, 0.58],
  [0.062, 0.63],
  [0.082, 0.685],
  [0.109, 0.746],
  [0.144, 0.81],
  [0.19, 0.879],
  [0.249, 0.952],
  [0.325, 1.028],
  [0.421, 1.107],
  [0.542, 1.19],
  [0.694, 1.276],
  [0.887, 1.366],
  [1.132, 1.461],
  [1.444, 1.562],
  [1.841, 1.669],
  [2.346, 1.782],
  [2.985, 1.901],
  [3.77, 2.023],
  [4.735, 2.147],
  [5.909, 2.274],
  [7.325, 2.401],
  [9.038, 2.529],
  [11.11, 2.66],
  [13.553, 2.789],
  [16.423, 2.915],
  [19.775, 3.039],
  [23.681, 3.16],
  [28.214, 3.278],
  [33.486, 3.393],
  [39.618, 3.506],
  [46.72, 3.616],
  [54.92, 3.724],
  [64.215, 3.826],
  [74.794, 3.924],
  [86.759, 4.016],
  [100.146, 4.102],
  [115.114, 4.181],
  [131.826, 4.255],
  [150.454, 4.322],
  [171.181, 4.383],
  [194.204, 4.438],
  [219.741, 4.488],
  [248.036, 4.532],
  [279.37, 4.57],
  [314.066, 4.604],
  [352.498, 4.633],
  [395.1, 4.657],
  [442.363, 4.677],
  [494.844, 4.694],
];

/**
 * Cold hydrogen: an isentrope of pure hydrogen from Becker et al. 2014 (ApJS 215, 21), as Zeng
 * et al. 2019 tabulate it (table 1 of the page above). Real giants hold helium too, and those near their
 * stars are heated and wider.
 */
const HYDROGEN: Curve = [
  [0.2984, 3.0968],
  [0.4288, 3.3382],
  [0.6188, 3.6086],
  [0.8944, 3.9084],
  [1.2936, 4.2389],
  [1.8715, 4.6017],
  [2.7077, 4.9989],
  [3.6147, 5.3324],
  [4.7507, 5.6607],
  [6.1927, 5.9896],
  [7.9978, 6.3164],
  [10.2261, 6.6384],
  [13.0278, 6.9632],
  [16.5697, 7.2937],
  [21.0428, 7.6308],
  [26.3386, 7.9551],
  [32.836, 8.2793],
  [40.7774, 8.6028],
  [50.0208, 8.9117],
  [60.3211, 9.1952],
  [72.176, 9.4636],
  [83.9682, 9.6841],
  [98.0269, 9.898],
  [116.4274, 10.1285],
  [137.9631, 10.3545],
  [163.8938, 10.5835],
  [194.145, 10.8094],
  [228.5169, 11.0263],
  [266.8885, 11.2296],
  [310.8067, 11.4241],
  [360.0325, 11.6064],
  [414.1303, 11.7726],
  [474.9556, 11.9267],
  [541.0643, 12.0645],
  [614.3686, 12.1889],
  [691.373, 12.2939],
  [775.2176, 12.3834],
  [866.8095, 12.4582],
  [967.1457, 12.5195],
  [1077.3149, 12.5688],
  [1194.2646, 12.6053],
];

export const MODELS: Record<ModelId, Model> = {
  iron: { label: "Iron", made: "pure iron", curve: IRON, source: ZENG },
  earthLike: {
    label: "Rock and iron, like Earth",
    made: "rock and iron in Earth's proportions, a third of it iron",
    curve: EARTH_LIKE,
    source: ZENG,
  },
  rock: { label: "Rock", made: "pure rock", curve: ROCK, source: ZENG },
  water: { label: "Water", made: "pure water", curve: WATER, source: ZENG },
  hydrogen: {
    label: "Cold hydrogen",
    made: "cold hydrogen",
    curve: HYDROGEN,
    source: "Becker et al. 2014, ApJS 215, 21, as Zeng et al. 2019 tabulate it",
  },
};

/** The masses a curve covers, Earth's. */
export function massRange(curve: Curve): [number, number] {
  return [curve[0][0], curve[curve.length - 1][0]];
}

/**
 * The radius a model gives a planet of a mass (both in Earth's), between the table's rows in
 * log mass and log radius, as the curve is drawn. Null outside the table.
 */
export function radiusOn(curve: Curve, mass: number): number | null {
  const [lightest, heaviest] = massRange(curve);
  if (!(mass >= lightest && mass <= heaviest)) return null;
  let hi = 1;
  while (hi < curve.length - 1 && curve[hi][0] < mass) hi++;
  const [m0, r0] = curve[hi - 1];
  const [m1, r1] = curve[hi];
  const f = (Math.log(mass) - Math.log(m0)) / (Math.log(m1) - Math.log(m0));
  return Math.exp(Math.log(r0) + f * (Math.log(r1) - Math.log(r0)));
}

/**
 * What a planet's mass and radius allow it to be made of, by the models:
 * - `dense`: under the iron curve, denser than pure iron, which no planet can be: its mass as
 *   published must be too large, or its radius too small;
 * - `rock`: on or under the rock curve, down to the iron curve, so rock and iron alone can make it;
 * - `between`: between the rock and water curves, so it needs something lighter than rock,
 *   such as water or a thin layer of gas;
 * - `gas`: above the water curve, so it needs a deep layer of light gas, hydrogen and helium.
 */
export type Composition = "dense" | "rock" | "between" | "gas";
/** Densest first, as the curves are listed. */
export const COMPOSITIONS: readonly Composition[] = ["dense", "rock", "between", "gas"];

export const COMPOSITION_LABELS: Record<Composition, string> = {
  dense: "Denser than iron",
  rock: "Rock and iron",
  between: "Water or a little gas",
  gas: "Thick gas",
};

/** Where on the chart each composition lies, as a sentence says it. */
export const COMPOSITION_PLACES: Record<Composition, string> = {
  dense: "under the iron curve",
  rock: "between the iron and rock curves",
  between: "between the rock and water curves",
  gas: "above the water curve",
};

/** What each composition says of a planet, or of several (`plural`). */
export function compositionMeans(composition: Composition, plural = false) {
  const it = plural ? "them" : "it";
  const needs = plural ? "they need" : "it needs";
  switch (composition) {
    case "dense":
      return plural
        ? "no planet can be denser than pure iron, so their masses as published must be too large, or their radii too small"
        : "no planet can be denser than pure iron, so its mass as published must be too large, or its radius too small";
    case "rock":
      return `rock and iron alone can make ${it}`;
    case "between":
      return `${needs} something lighter than rock, such as water or a thin layer of gas`;
    case "gas":
      return `${needs} a thick layer of light gas, hydrogen and helium`;
  }
}

/** A curve's heaviest planet and its radius. */
const lastOf = (curve: Curve) => curve[curve.length - 1];

/**
 * What a planet's mass and radius (Earth's) allow it to be, or null where the models can't say:
 * below the water table's lightest planet, or past the rock table's heaviest and not wider
 * than any water world (KOI-2513.01, 7,310 Earth masses in 2.8 Earth radii, as published).
 *
 * Past a table's heaviest planet, its last radius stands in only where that hardly changes the
 * answer. Water's curve has all but stopped growing there (0.4% over its last 50 Earth masses),
 * and the chart's planets past it that are wider are giants, far wider. Iron's is still
 * growing at its last row (127 Earth masses), so a planet narrower than its last radius is
 * under the curve. Rock's isn't extended: nothing known is that massive and that small.
 */
export function compositionOf(mass: number, radius: number): Composition | null {
  if (!(mass > 0) || !(radius > 0)) return null;
  const [waterMass, waterRadius] = lastOf(WATER);
  const water = mass > waterMass ? waterRadius : radiusOn(WATER, mass);
  if (water === null) return null;
  if (radius > water) return "gas";
  const rock = radiusOn(ROCK, mass);
  // Water's table starts heavier than rock's, so this is past rock's heaviest planet.
  if (rock === null) return null;
  if (radius > rock) return "between";
  const [ironMass, ironRadius] = lastOf(IRON);
  const iron = mass > ironMass ? ironRadius : radiusOn(IRON, mass);
  return iron !== null && radius < iron ? "dense" : "rock";
}

/** The radius each model gives at a mass, where its table reaches it. */
export function radiiAt(mass: number): Record<ModelId, number | null> {
  return Object.fromEntries(
    MODEL_IDS.map((id) => [id, radiusOn(MODELS[id].curve, mass)]),
  ) as Record<ModelId, number | null>;
}
