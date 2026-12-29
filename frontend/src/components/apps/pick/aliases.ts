// The other names a picked star's card lists: the few an astronomer would look it up by, of
// the dozens SIMBAD collects for a well-known star. Its full page has them all.
import { designationLabel } from "#/components/apps/constellations/names";

/** How many the card lists at most. */
export const MAX_ALIASES = 5;
/** How many of them may be proper names, so the catalogs' numbers keep their places. */
const MAX_NAMES = 2;

/** The catalogs worth listing after its names, the best known first: one entry from each. */
const CATALOGS = [
  "bayer_flamsteed",
  "hip",
  "hd",
  "gj",
  "gaia",
  "hr",
  "variable_star",
  "kic",
  "tyc",
  "2mass",
  "sao",
  "tic",
] as const;
type Kind = "name" | (typeof CATALOGS)[number];

export interface Identifier {
  identifier: string;
  namespace: string;
}

/**
 * Which kind an identifier is, by the API's namespace for it. The NASA Exoplanet Archive's
 * host names are all `name`, many of them another catalog's designation (Pollux is HD 62509
 * there), so those go by how they're written. Null for a kind not worth listing.
 */
function kindOf({ identifier, namespace }: Identifier): Kind | null {
  // SIMBAD keeps the names the IAU approved apart, as name-iau: Malmok, for WASP-39.
  if (["popular_name", "display_name", "name-iau"].includes(namespace)) return "name";
  if (namespace === "gaia_dr4" || namespace === "gaia_dr3") return "gaia";
  // SIMBAD's plain "gaia" is DR1's, whose ids no one uses now.
  if (namespace === "gaia") return null;
  if (namespace !== "name") return CATALOGS.find((c) => c === namespace) ?? null;
  const catalog = /^(HIP|HD|HR|GJ) \d/.exec(identifier)?.[1].toLowerCase();
  if (catalog) return catalog as Kind;
  if (/^(\d+|[a-z]{2,3}\.?(\d\d)?) [A-Z][A-Za-z]{2}( [A-Z])?$/.test(identifier)) {
    return "bayer_flamsteed";
  }
  // A survey's number for it, coordinates and all, isn't a name, nor is GJ's old spelling.
  return /\d{4}|^Gl \d/.test(identifier) ? null : "name";
}

/** A name's letters and digits alone, without a possessive: "Barnard's star", "Barnard Star". */
const plain = (name: string) =>
  name
    .toLowerCase()
    .replace(/['’]s\b/g, "")
    .replace(/[^\p{L}\d]/gu, "");

/**
 * Which of one kind's identifiers comes first: Gaia's newest release, Bayer's letters before
 * Flamsteed's numbers, then the plainest (GJ 721, not GJ 721.0).
 */
function plainest(a: Identifier, b: Identifier) {
  const dr3 = (i: Identifier) => Number(i.namespace === "gaia_dr3");
  const numbered = (i: Identifier) => Number(/^\d/.test(i.identifier));
  return dr3(a) - dr3(b) || numbered(a) - numbered(b) || a.identifier.length - b.identifier.length;
}

/**
 * A star's aliases, at most MAX_ALIASES. None is what the card already calls it (`shown`), or
 * only spells that otherwise: "Proxima Cen" for Proxima Centauri, GJ 412 for GJ 412 A.
 */
export function aliasesOf(identifiers: Identifier[], shown: string[]): string[] {
  const taken = shown.map(plain);
  const fresh = identifiers
    .filter((i) => {
      const own = plain(i.identifier);
      return !taken.some((t) => t.includes(own) || own.includes(t));
    })
    .sort(plainest);
  const of = (kind: Kind) => fresh.filter((i) => kindOf(i) === kind).map((i) => i.identifier);
  return [
    ...of("name").slice(0, MAX_NAMES),
    ...CATALOGS.flatMap((kind) => of(kind).slice(0, 1)).map(designationLabel),
  ].slice(0, MAX_ALIASES);
}
