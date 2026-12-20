// Telling a star's proper name from a designation.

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
