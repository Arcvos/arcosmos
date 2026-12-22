// The code in a student link, https://labs.arcosmos.space/a/k7qm-r2xd: eight letters and digits
// (api/src/classroom/), written with a dash so it can be read out or copied by hand. The dash
// also keeps it text: the router reads a search value as JSON, and 23e45678 is a number.

import { labsOriginOf } from "./hosts";

const LENGTH = 8;

/** A code as it's stored, whatever case or punctuation it came with; null if it can't be one. */
export function codeOf(text: string): string | null {
  const code = text.toLowerCase().replace(/[^a-z0-9]/g, "");
  return code.length === LENGTH ? code : null;
}

/** A code as links write it: k7qm-r2xd. */
export const writtenCode = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`;

/** The link students open, on the labs' host beside `origin` (lib/hosts.ts). */
export const studentLink = (origin: string, code: string) =>
  `${labsOriginOf(origin)}/a/${writtenCode(code)}`;
