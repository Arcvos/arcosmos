// Catalog numbers typed without their catalog's name. A reader with a list of ids types
// only the numbers, so every app's search reads a bare number as the designation it stands
// for, by its length. So far HIP and Gaia DR3, the two catalogs readers bring numbers from.

/** A HIP number has at most six digits: the catalog ends at 120416. Leading zeros are dropped. */
const HIP_NUMBER = /^0*(\d{1,6})$/;
/** A Gaia source id is a 64-bit number, 10 to 19 digits long for any source on the sky. */
const GAIA_ID = /^\d{10,19}$/;

/**
 * The identifier a search names: up to six digits is a HIP number ("70890" is HIP 70890),
 * and 10 to 19 digits a Gaia DR3 source id. Anything else, a number of seven to nine digits
 * included, is left as typed.
 *
 * Every identifier the site sends the API passes through here (identifierParam in
 * server/api.ts), and so does every one it shows in a curl command (pathSegment in
 * ApiCallsSheet.tsx), so the two always agree.
 */
export function identifierOf(q: string) {
  const text = q.trim();
  if (GAIA_ID.test(text)) return `Gaia DR3 ${text}`;
  const hip = HIP_NUMBER.exec(text);
  if (hip) return `HIP ${Number(hip[1])}`;
  return text;
}
