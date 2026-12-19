// The API never keeps a wrong Gaia DR3 to DR4 match because a build couldn't be read for a
// moment: gaiaLookup()'s dr4Of(), build() and remember().
// @models api/src/v1/gaia-sources.ts dr4Of sameNumberDr3 renumberedFrom remember unreadable
// @models api/src/gaia/catalog.ts NoGaiaBuildError
// @control UNREADABLE_IS_A_503=false breaks everyAnswerKeptIsRight
//
// A build that failed to open counted as missing. Without the links, a renumbered DR3 source
// went to the DR4 source that took its number, another star, for the isolate's life.
//
// DR3 source 1 is DR4's source 1 (DR4 says so, as for 97% of them). ESA's links give DR3
// source 2 the renumbered DR4 source 9; DR4 also has a source 2, with no DR3 counterpart, at
// the same place and brightness. Both builds are there. Any one request may fail to open them.
const UNREADABLE_IS_A_503 = true; // build() throws, so remember() keeps nothing

type Dr3 = 1 | 2;
type Answer = number | null;
const TRUTH = { 1: 1, 2: 9 };

let dr4Of: { 1?: Answer; 2?: Answer } = {}; // what the isolate keeps

/** link(): a DR4 source's dr3_source_id. */
const link = (opens: boolean, source: number): { dr3: Answer } | null =>
  !opens ? null : source === 1 ? { dr3: 1 } : source === 9 ? { dr3: 2 } : { dr3: null };
/** The renumbered DR4 source the links give a DR3 source. */
const renumberedFrom = (opens: boolean, dr3: Dr3): Answer => (opens && dr3 === 2 ? 9 : null);
/** The same number, place and brightness, with no counterpart, and no other by the links. */
const sameNumberDr3 = (dr4: boolean, links: boolean, source: Dr3): Answer =>
  link(dr4, source)?.dr3 === null && renumberedFrom(links, source) === null ? source : null;

/** One request's lookup, and which builds opened for it. */
export function lookUp(source: Dr3, dr4Opens: boolean, linksOpen: boolean): void {
  if (dr4Of[source] !== undefined) return; // answered from what's kept
  if (UNREADABLE_IS_A_503 && !(dr4Opens && linksOpen)) return; // a 503
  let answer: Answer = null;
  const same = link(dr4Opens, source);
  if (same?.dr3 === source) answer = source;
  else {
    const renumbered = renumberedFrom(linksOpen, source);
    if (renumbered !== null) answer = link(dr4Opens, renumbered)?.dr3 === source ? renumbered : null;
    else if (same && same.dr3 === null && sameNumberDr3(dr4Opens, linksOpen, source) === source) answer = source;
  }
  dr4Of = { ...dr4Of, [source]: answer };
}

/** Both have a match, so "none" is as wrong an answer to keep as another star. */
export function everyAnswerKeptIsRight(): boolean {
  return ([1, 2] as Dr3[]).every((s) => dr4Of[s] === undefined || dr4Of[s] === TRUTH[s]);
}
