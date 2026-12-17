// The stars the largest-stars list (/largest-stars) ranks: well-known large stars, each as
// the API resolves it. A list, not a search: the API can't sort every star by radius, and
// most stars' radii are Gaia's model estimates, which aren't made for supergiants. A star
// whose radius is only a model's is left off the page, as it says.
//
// Checked against the API on 2026-12-05: each resolves to one star. NML Cygni, VX
// Sagittarii, HR 5171 A, AH Scorpii, BI Cygni, BC Cygni, PZ Cassiopeiae and V354 Cephei had
// only a model radius then (NML Cygni's 171 R☉, about a tenth of what papers find), so they
// wait for the literature compilation. VX Sagittarii, HR 5171 A and AH Scorpii joined on
// 2026-12-17, with the compilation's measured diameters.

/** A star of the list: what the API is asked for, and the name it's known by where that isn't its own. */
export interface LargeStar {
  q: string;
  /** A better-known name to print under the star's own, as "μ Cephei" under the Garnet Star. */
  known?: string;
}

export const LARGE_STARS: LargeStar[] = [
  // The literature compilation's, which holds them because the catalogs can't size them.
  { q: "Stephenson 2-18" },
  { q: "WOH G64" },
  { q: "Westerlund 1-26" },
  { q: "VY CMa", known: "VY Canis Majoris" },
  { q: "KY Cyg", known: "KY Cygni" },
  { q: "UY Sct", known: "UY Scuti" },
  { q: "RW Cep", known: "RW Cephei" },
  { q: "mu Cep", known: "μ Cephei" },
  { q: "S Per", known: "S Persei" },
  { q: "rho Cas", known: "ρ Cassiopeiae" },
  { q: "Pistol Star" },
  { q: "Alnilam" },
  { q: "VX Sgr", known: "VX Sagittarii" },
  { q: "HR 5171 A" },
  { q: "AH Sco", known: "AH Scorpii" },
  { q: "KW Sgr", known: "KW Sagittarii" },
  // Red supergiants and hypergiants the catalogs give a diameter for.
  { q: "V602 Car" },
  { q: "V396 Cen" },
  { q: "CK Car" },
  { q: "Antares" },
  { q: "119 Tau", known: "CE Tauri" },
  { q: "Betelgeuse" },
  { q: "VV Cep", known: "VV Cephei" },
  // Giants and supergiants of the night sky, and the largest stars of the AGB.
  { q: "R Scl", known: "R Sculptoris" },
  { q: "Y CVn" },
  { q: "TX Psc", known: "TX Piscium" },
  { q: "eps Aur", known: "ε Aurigae" },
  { q: "Wezen" },
  { q: "Sadr" },
  { q: "zet Cep", known: "ζ Cephei" },
  { q: "Enif" },
  { q: "Scheat" },
  { q: "mu Gem", known: "μ Geminorum" },
  { q: "Deneb" },
  { q: "Menkar" },
  { q: "Mirach" },
  { q: "Gacrux" },
  { q: "Rigel" },
  { q: "Canopus" },
  { q: "Polaris" },
  { q: "Aldebaran" },
  { q: "Arcturus" },
];
