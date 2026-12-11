// How the router reads and writes a page's query (router.tsx).
import { parseSearchWith, stringifySearchWith } from "@tanstack/react-router";

/**
 * How a search value in the address is read: as JSON, the router's default, except a whole
 * number of 16 digits or more, which stays text. Such a number is an identifier, a Gaia
 * source id (?q=5853498713190525696), and as a JSON number it is rounded past 2^53 and
 * names another source or none.
 */
function parseSearchValue(value: string) {
  return /^\d{16,}$/.test(value) ? value : JSON.parse(value);
}

export const parseSearch = parseSearchWith(parseSearchValue);

export const stringifySearch = stringifySearchWith(JSON.stringify, parseSearchValue);
