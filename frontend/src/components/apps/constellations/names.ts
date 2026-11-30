// How the constellation viewer names a star: its proper name where it has one, else its
// Bayer or Flamsteed designation with the Greek letter written out.

/** SIMBAD's spellings of the Greek letters in Bayer designations. */
const GREEK: Record<string, string> = {
  alf: "α",
  bet: "β",
  gam: "γ",
  del: "δ",
  eps: "ε",
  zet: "ζ",
  eta: "η",
  tet: "θ",
  iot: "ι",
  kap: "κ",
  lam: "λ",
  "mu.": "μ",
  "nu.": "ν",
  ksi: "ξ",
  omi: "ο",
  "pi.": "π",
  rho: "ρ",
  sig: "σ",
  tau: "τ",
  ups: "υ",
  phi: "φ",
  chi: "χ",
  psi: "ψ",
  ome: "ω",
};

const SUPERSCRIPTS = "⁰¹²³⁴⁵⁶⁷⁸⁹";

/**
 * A designation as it is usually printed: `alf Ori` as α Ori, `mu.01 Sco` as μ¹ Sco. A
 * Flamsteed number (`23 UMa`) or anything else stays as it is.
 */
export function designationLabel(id: string) {
  const match = /^([a-z]{2,3}\.?)(\d{2})? (.+)$/.exec(id);
  const letter = match && GREEK[match[1]];
  if (!match || !letter) return id;
  const index = match[2]
    ? String(Number(match[2]))
        .split("")
        .map((d) => SUPERSCRIPTS[Number(d)])
        .join("")
    : "";
  return `${letter}${index} ${match[3]}`;
}

/**
 * Whether a canonical name is a proper name, such as Betelgeuse or Mizar A, and not a
 * designation (`ups UMa`, `GJ 3559 A`, `109 Vir`): it starts with a capital and has no
 * digits.
 */
export function isProperName(name: string) {
  return /^\p{Lu}[\p{L}' -]+$/u.test(name) && !/^[A-Z]{2,} /.test(name);
}

/** The name drawn beside a star: its proper name, else its designation. */
export function starLabel(canonicalName: string | null, id: string) {
  return canonicalName && isProperName(canonicalName) ? canonicalName : designationLabel(id);
}
