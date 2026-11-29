// Which star names the map always shows: the popular ones, which people come looking for.
// A popular star has a proper name ("Vega", "Barnard's star", not "GJ 411" or "eps Eri")
// and is either bright to the eye or near the Sun. In the nearby-stars table that is about
// 140 stars: Sirius, Vega, Arcturus, Capella, Aldebaran, the Big Dipper's, Proxima Centauri,
// Barnard's star and the like, and not the exoplanet hosts' newer names (Ogma, Veritate).

/** The faintest apparent G a proper-named star may have and be popular, unless it's near. */
export const POPULAR_G = 4;

/** Proper-named stars this near the Sun (pc, about 49 ly) are popular however faint. */
export const POPULAR_NEAR_PC = 15;

/**
 * A designation made of letters only: a Bayer letter (Greek, abbreviated, or Latin) or a
 * variable star's letters, then a constellation, then perhaps a component. "eps Eri", "mu.
 * Ara", "p Vel", "YZ Cet", "ups UMa", "alf Cen A". Other designations hold digits.
 */
const LETTER_DESIGNATION = /^([a-z]{1,3}\.?|[A-Z]{1,2}) [A-Z][A-Za-z]{2}( [A-Z])?$/;

/** Whether a star's name is a proper name, as identity sync takes them from SIMBAD, rather than a designation. */
export function isProperName(name: string) {
  return !/\d/.test(name) && !LETTER_DESIGNATION.test(name);
}

/**
 * Whether a name says more than the star's row does, to be worth showing unasked: not a bare
 * Gaia designation, which many GCNS stars are named by ("Gaia DR3 2283814426695632896").
 */
export function isLabelName(name: string) {
  return !/^Gaia E?DR\d /.test(name);
}

/**
 * Whether a star is popular: a proper name, and bright to the eye (apparent G at most
 * POPULAR_G), too bright for Gaia (no G: Sirius, Vega, Arcturus), or within POPULAR_NEAR_PC.
 */
export function isPopular(name: string, gMag: number | null, distancePc: number) {
  return (
    isProperName(name) && (gMag === null || gMag <= POPULAR_G || distancePc <= POPULAR_NEAR_PC)
  );
}
