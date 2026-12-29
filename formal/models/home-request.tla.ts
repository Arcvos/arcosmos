// The home page's request box: whatever order its requests answer in, the answer shown ends as
// the last one sent's, and the box never waits with nothing on its way.
// @models frontend/src/components/home/TryIt.tsx send latest setPending setShown
// @control ONLY_THE_LAST=false breaks theLastRequestIsTheOneShown
//
// Nothing stops a visitor sending a second name while the first is still being asked for.
const ONLY_THE_LAST = true; // send() returns when `request !== latest.current`

type Name = "x" | "y";

let latest = 0; // latest.current
let lastSent: Name | null = null;
let pending: Name | null = null;
let shown: Name | null = null; // the name the answer, or its failure, is for
let sent: { request: number; name: Name }[] = [];

/** send(), up to its await. */
export function send(name: Name): void {
  if (latest >= 3) return; // bound: three requests in all
  latest = latest + 1;
  lastSent = name;
  pending = name;
  sent = [...sent, { request: latest, name }];
}
/** send(), after its await: an answer, an error or nothing at all, which it takes alike. */
export function answers(i: 0 | 1 | 2): void {
  if (i >= sent.length) return;
  const { request, name } = sent[i];
  sent = sent.filter((_, j) => j !== i);
  if (ONLY_THE_LAST && request !== latest) return;
  shown = name;
  pending = null;
}

export function theLastRequestIsTheOneShown(): boolean {
  return sent.length > 0 || shown === lastSent;
}
export function aWaitingBoxIsWaitingForSomething(): boolean {
  return pending === null || sent.length > 0;
}
