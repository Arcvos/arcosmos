// The system viewer's habitable-zone view, in its pages' URLs, so a link or a lab step opens
// the same drawing. Kept out of the canonical address, as `compare` is: a view, not a page.
import { mainSequenceStar } from "./main-sequence";

export interface ZoneView {
  /** `false` hides the zone; it's drawn when left out. */
  zone?: false;
  /** `true` draws the Sun's planets over the system, at the same scale. */
  sun?: true;
  /** A main-sequence star put in the host's place, by type ("K5V"). */
  star?: string;
}

/** The zone view a URL's search gives. The router reads `?zone=false` as a boolean. */
export function zoneViewOf(search: Record<string, unknown>): ZoneView {
  const star = typeof search.star === "string" ? mainSequenceStar(search.star)?.type : undefined;
  return {
    ...(search.zone === false || search.zone === "false" ? { zone: false as const } : {}),
    ...(search.sun === true || search.sun === "true" ? { sun: true as const } : {}),
    ...(star ? { star } : {}),
  };
}

/** A search with this zone view in place of the last, its keys left out when unset. */
export function withZoneView<S extends object>(search: S, view: ZoneView): S & ZoneView {
  const next: Record<string, unknown> = { ...(search as Record<string, unknown>) };
  delete next.zone;
  delete next.sun;
  delete next.star;
  return { ...next, ...view } as S & ZoneView;
}
