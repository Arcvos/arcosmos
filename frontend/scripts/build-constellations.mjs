// Builds the constellation viewer's figures: frontend/src/components/apps/constellations/figures.ts.
//
//   node frontend/scripts/build-constellations.mjs
//
// The figures below are the source: which stars each constellation is drawn from, and
// which are joined. Figures are a convention, not catalog data (the IAU defines only
// boundaries), so these are written here by hand, after the commonly drawn ones. Stars are
// named as SIMBAD writes Bayer and Flamsteed designations (`alf Ori`, `mu. UMa`,
// `del02 Lyr`, `23 UMa`), which the Arcosmos API resolves.
//
// The app gets every position, name and measurement from the API. The one thing the API
// doesn't hold is a visual magnitude for the bright stars (SIMBAD's fluxes aren't harvested,
// and Gaia has no G for most of them), and a constellation needs its stars sized by
// brightness to look like itself. So this script asks SIMBAD's TAP service once for each
// star's V (else G) and B, and writes them beside the figure, for the drawing only. It fails if a
// star isn't in SIMBAD under the name given.

import { execSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const OUT = fileURLToPath(
  new URL("../src/components/apps/constellations/figures.ts", import.meta.url),
);
/** SIMBAD's TAP service: CDS, then its mirrors, as the SIMBAD ingest tries them. */
const HOSTS = [
  "https://simbad.cds.unistra.fr/simbad/sim-tap",
  "https://simbad.cfa.harvard.edu/simbad/sim-tap",
  "https://simbad.idia.ac.za/simbad/sim-tap",
];

/**
 * Each figure: `paths` are runs of joined stars, by Bayer letter or Flamsteed number within
 * the constellation (`alf-bet-gam`). A star of another constellation is written in full
 * (`alf And`).
 */
const FIGURES = [
  {
    key: "orion",
    name: "Orion",
    abbr: "Ori",
    meaning: "the Hunter",
    paths: ["lam-alf-zet-kap-bet-del-gam-lam", "alf-gam", "del-eps-zet"],
  },
  {
    key: "ursa-major",
    name: "Ursa Major",
    abbr: "UMa",
    meaning: "the Great Bear",
    paths: [
      "eta-zet01-eps-del-alf-bet-gam-del",
      "alf-23-omi-ups-bet",
      "ups-tet-iot",
      "tet-kap",
      "gam-chi-psi-mu.-lam",
      "chi-nu.-ksi",
    ],
  },
  {
    key: "ursa-minor",
    name: "Ursa Minor",
    abbr: "UMi",
    meaning: "the Little Bear",
    paths: ["alf-del-eps-zet-bet-gam-eta-zet"],
  },
  {
    key: "cassiopeia",
    name: "Cassiopeia",
    abbr: "Cas",
    meaning: "the Queen",
    paths: ["bet-alf-gam-del-eps"],
  },
  {
    key: "cygnus",
    name: "Cygnus",
    abbr: "Cyg",
    meaning: "the Swan",
    paths: ["alf-gam-eta-bet01", "zet-eps-gam-del-iot-kap"],
  },
  {
    key: "lyra",
    name: "Lyra",
    abbr: "Lyr",
    meaning: "the Lyre",
    paths: ["alf-zet01-del02-gam-bet-zet01"],
  },
  {
    key: "aquila",
    name: "Aquila",
    abbr: "Aql",
    meaning: "the Eagle",
    paths: ["gam-alf-bet-tet-eta-del-alf", "zet-del-lam"],
  },
  {
    key: "scorpius",
    name: "Scorpius",
    abbr: "Sco",
    meaning: "the Scorpion",
    paths: ["bet-del-pi.", "del-sig-alf-tau-eps-mu.01-zet02-eta-tet-iot01-kap-lam-ups"],
  },
  {
    key: "sagittarius",
    name: "Sagittarius",
    abbr: "Sgr",
    meaning: "the Archer",
    paths: ["gam02-del-eps-gam02", "del-lam-phi-del", "eps-zet-phi-sig-tau-zet"],
  },
  {
    key: "leo",
    name: "Leo",
    abbr: "Leo",
    meaning: "the Lion",
    paths: ["eps-mu.-zet-gam01-eta-alf", "eta-tet-bet-del-gam01", "del-tet"],
  },
  {
    key: "taurus",
    name: "Taurus",
    abbr: "Tau",
    meaning: "the Bull",
    paths: ["zet-alf-gam-del01-eps-bet", "gam-lam-ksi"],
  },
  {
    key: "gemini",
    name: "Gemini",
    abbr: "Gem",
    meaning: "the Twins",
    paths: [
      "alf-tau-eps-mu.-eta",
      "eps-nu.",
      "tau-tet",
      "bet-ups-del-zet-gam",
      "del-lam-ksi",
      "tau-iot-ups-kap",
    ],
  },
  {
    key: "canis-major",
    name: "Canis Major",
    abbr: "CMa",
    meaning: "the Great Dog",
    paths: ["bet-alf-omi02-del-eta", "del-sig-eps", "alf-iot-gam-tet-iot"],
  },
  {
    key: "crux",
    name: "Crux",
    abbr: "Cru",
    meaning: "the Southern Cross",
    paths: ["alf01-gam", "bet-del"],
  },
  {
    key: "centaurus",
    name: "Centaurus",
    abbr: "Cen",
    meaning: "the Centaur",
    paths: [
      "alf-eps-bet",
      "eps-zet-mu.-nu.-iot-gam-eps",
      "gam-sig-del-pi.",
      "nu.-tet",
      "mu.-eta-kap",
    ],
  },
  {
    key: "andromeda",
    name: "Andromeda",
    abbr: "And",
    meaning: "the Chained Princess",
    paths: ["alf-del-bet-gam", "bet-mu.-nu."],
  },
  {
    key: "pegasus",
    name: "Pegasus",
    abbr: "Peg",
    meaning: "the Winged Horse",
    paths: ["alf-bet-alf And-gam-alf", "alf-ksi-zet-tet-eps", "bet-mu.-lam-iot-kap", "bet-eta"],
  },
  {
    key: "perseus",
    name: "Perseus",
    abbr: "Per",
    meaning: "the Hero",
    paths: ["eta-gam-alf-del-eps-ksi-zet", "alf-kap-bet-rho", "bet-eps"],
  },
  {
    key: "bootes",
    name: "Boötes",
    abbr: "Boo",
    meaning: "the Herdsman",
    paths: ["alf-eps-del-bet-gam-rho-alf", "eta-alf-zet"],
  },
  {
    key: "virgo",
    name: "Virgo",
    abbr: "Vir",
    meaning: "the Maiden",
    paths: ["alf-tet-gam-del-zet-alf", "bet-eta-gam", "del-eps", "zet-tau-109", "zet-iot-mu."],
  },
];

/** A path's token as a designation: `alf` in Orion is `alf Ori`; `alf And` stays. */
function designation(token, abbr) {
  return token.includes(" ") ? token : `${token} ${abbr}`;
}

async function magnitudes(ids) {
  const list = ids.map((id) => `'* ${id.replaceAll("'", "''")}'`).join(", ");
  const query = `SELECT i.id, b.main_id, b.otype, f.V, f.B, f.G
    FROM ident AS i JOIN basic AS b ON b.oid = i.oidref
    LEFT JOIN allfluxes AS f ON f.oidref = b.oid
    WHERE i.id IN (${list})`;
  let data;
  const failures = [];
  for (const host of HOSTS) {
    try {
      const res = await fetch(`${host}/sync`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ request: "doQuery", lang: "adql", format: "json", query }),
        signal: AbortSignal.timeout(60_000),
      });
      if (!res.ok) throw new Error(`answered ${res.status}`);
      ({ data } = await res.json());
      console.log(`Magnitudes from ${host}`);
      break;
    } catch (error) {
      failures.push(`${host}: ${error.message}`);
    }
  }
  if (!data) throw new Error(`No SIMBAD TAP host answered.\n${failures.join("\n")}`);
  return new Map(
    data.map(([id, main, otype, v, b, g]) => [id.replace(/^\*\s+/, ""), { main, otype, v, b, g }]),
  );
}

const figures = FIGURES.map((f) => {
  const stars = [];
  const index = (token) => {
    const id = designation(token, f.abbr);
    if (!stars.includes(id)) stars.push(id);
    return stars.indexOf(id);
  };
  const lines = [];
  for (const path of f.paths) {
    const run = path.split("-").map(index);
    for (let i = 1; i < run.length; i++) {
      const pair = [run[i - 1], run[i]];
      if (pair[0] === pair[1]) throw new Error(`${f.name}: a star joined to itself in ${path}`);
      if (
        lines.some(([a, b]) => (a === pair[0] && b === pair[1]) || (a === pair[1] && b === pair[0]))
      ) {
        throw new Error(`${f.name}: ${path} repeats a line`);
      }
      lines.push(pair);
    }
  }
  return { ...f, stars, lines };
});

const all = [...new Set(figures.flatMap((f) => f.stars))];
const found = await magnitudes(all);
const missing = all.filter((id) => !found.has(id));
if (missing.length) throw new Error(`Not in SIMBAD under these names: ${missing.join(", ")}`);
const faint = all.filter((id) => found.get(id).v === null && found.get(id).g === null);
if (faint.length) throw new Error(`SIMBAD has neither V nor G for: ${faint.join(", ")}`);

const round = (x) => Math.round(x * 100) / 100;
const out = figures.map((f) => ({
  key: f.key,
  name: f.name,
  abbr: f.abbr,
  meaning: f.meaning,
  stars: f.stars.map((id) => {
    const { v, b, g } = found.get(id);
    if (v === null) return { id, mag: round(g), band: "G", bv: null };
    return { id, mag: round(v), band: "V", bv: b === null ? null : round(b - v) };
  }),
  lines: f.lines,
}));

const today = new Date().toISOString().slice(0, 10);
const body = out
  .map((f) => {
    const stars = f.stars.map((s) => `      ${JSON.stringify(s)},`).join("\n");
    return `  {
    key: ${JSON.stringify(f.key)},
    name: ${JSON.stringify(f.name)},
    abbr: ${JSON.stringify(f.abbr)},
    meaning: ${JSON.stringify(f.meaning)},
    stars: [
${stars}
    ],
    lines: ${JSON.stringify(f.lines)},
  },`;
  })
  .join("\n");

await writeFile(
  OUT,
  `// Generated by frontend/scripts/build-constellations.mjs. Edit the figures there, not here.
//
// Which stars each constellation is drawn from and which are joined: a convention, written
// by hand. Each star's magnitude and B − V are SIMBAD's, for the drawing only (its size and tint).
// Everything else the app shows comes from the Arcosmos API.

/** A star of a figure. */
export interface FigureStar {
  /** Its designation as SIMBAD writes it, which the API resolves: \`alf Ori\`. */
  id: string;
  /** Apparent magnitude, from SIMBAD: V, or Gaia's G for the few stars it has no V for. */
  mag: number;
  band: "V" | "G";
  /** B − V, from SIMBAD, or null where it lacks either. */
  bv: number | null;
}

export interface Figure {
  /** Its name in the URL. */
  key: string;
  name: string;
  /** The IAU's three-letter abbreviation. */
  abbr: string;
  /** What the name means, as "the Hunter". */
  meaning: string;
  stars: FigureStar[];
  /** The joined pairs, as indexes into \`stars\`. */
  lines: [number, number][];
}

/** When the magnitudes were read from SIMBAD. */
export const MAGNITUDES_RETRIEVED = ${JSON.stringify(today)};

export const FIGURES: Figure[] = [
${body}
];
`,
);

// As the formatter would write it, so a rebuild changes only what changed.
execSync(`vp fmt "${OUT}"`, { stdio: "inherit" });

for (const f of out) {
  const names = f.stars.map((s) => `${s.id} ${s.mag}${s.band === "G" ? "G" : ""}`).join(", ");
  console.log(`${f.name}: ${f.stars.length} stars, ${f.lines.length} lines\n  ${names}`);
}
const odd = all.filter((id) => !/\*/.test(found.get(id).otype) && found.get(id).otype !== "**");
console.log(
  `\n${all.length} stars. Types: ${[...new Set(all.map((id) => found.get(id).otype))].join(" ")}`,
);
if (odd.length)
  console.log(`Check these types: ${odd.map((id) => `${id} (${found.get(id).otype})`).join(", ")}`);
