// Two tabs on one assignment, where the browser keeps a student's work for every tab
// (finish_later): neither loses an answer given in the other, nor puts one under a student who
// has started since, and the class's results still end with the last answer.
// @models frontend/src/components/labs/useAnswers.ts latest withSent heard replaced
// @models frontend/src/components/labs/saved.ts latest withSent nextUnsent writeSaved
// @control READS_WHAT_IS_STORED=false breaks noAnswerIsLost
// @control STOPS_WHERE_REPLACED=false breaks noAnswerGoesToAnotherStudent
// @control MARKS_ONLY_ITS_OWN=false breaks theResultsHaveWhatThePageThinksTheyHave
//
// One step, and at most two students: the first, and one who starts again from the link. The
// real latest(), withSent() and nextUnsent() run here. A tab reads the store and writes it back
// at once, as no other tab's script can come between two calls a person's click makes.
//
// Not here: work removed from the browser, or moved into a tab, after which each tab carries on
// by itself (saved.test.ts), and the order replies come in within one tab (class-answers).
import { latest, nextUnsent, withSent, type Saved } from "../../frontend/src/components/labs/saved.ts";
const READS_WHAT_IS_STORED = true; // latest(readSaved(key), mine), not the page's own copy
const STOPS_WHERE_REPLACED = true; // if (replaced) return show(run)
const MARKS_ONLY_ITS_OWN = true; // withSent(s, sitting, …), not whatever is stored by then

const ANSWERS = 3;
type Tab = 0 | 1;
type Sitting = 1 | 2;
interface Run {
  sitting: Sitting;
  attempts: number;
  sent: number;
}
interface Request {
  state: "none" | "sent" | "arrived";
  sitting: Sitting;
  attempts: number;
}
const NONE: Request = { state: "none", sitting: 1, attempts: 0 };

let stored: Run = { sitting: 1, attempts: 0, sent: 0 };
let shown: Run[] = [
  { sitting: 1, attempts: 0, sent: 0 },
  { sitting: 1, attempts: 0, sent: 0 },
];
let requests: Request[] = [NONE, NONE];
/** Each student's answers, as given. */
let given: number[] = [0, 0];
/** lab_answers: the latest answer the results have of each. */
let held: number[] = [0, 0];
let mixed = false;

const put = <T>(list: T[], at: number, value: T) => list.map((x, i) => (i === at ? value : x));
const saved = (run: Run) =>
  ({
    student: "",
    sitting: String(run.sitting),
    outcomes: run.attempts > 0 ? { step: { attempts: run.attempts } } : {},
    sent: { step: run.sent },
  }) as unknown as Saved;
const runOf = (from: Saved): Run => ({
  sitting: from.sitting === "2" ? 2 : 1,
  attempts: from.outcomes.step?.attempts ?? 0,
  sent: from.sent?.step ?? 0,
});

/** What a tab's change is made to: null where it only shows what another student has begun. */
function base(tab: Tab): Run | null {
  if (!READS_WHAT_IS_STORED) return shown[tab];
  const { run, replaced } = latest(saved(stored), saved(shown[tab]));
  return replaced && STOPS_WHERE_REPLACED ? null : runOf(run);
}
function change(tab: Tab, next: Run) {
  stored = next;
  shown = put(shown, tab, next);
}

export function answers(tab: Tab): void {
  if (given[0] + given[1] === ANSWERS) return;
  const run = base(tab);
  if (!run) {
    shown = put(shown, tab, stored);
    return;
  }
  mixed = mixed || run.sitting !== shown[tab].sitting;
  given = put(given, run.sitting - 1, given[run.sitting - 1] + 1);
  change(tab, { ...run, attempts: run.attempts + 1 });
}
/** The storage event, some time after the other tab's change. @fair */
export function hears(tab: Tab): void {
  shown = put(shown, tab, stored);
}
/** Another student starts from the link, in either tab. */
export function startsAgain(tab: Tab): void {
  if (stored.sitting === 2) return;
  change(tab, { sitting: 2, attempts: 0, sent: 0 });
}
/** @fair */
export function sends(tab: Tab): void {
  if (requests[tab].state !== "none" || !nextUnsent(saved(shown[tab]))) return;
  const { sitting, attempts } = shown[tab];
  requests = put(requests, tab, { state: "sent", sitting, attempts });
}
/** @fair */
export function arrives(tab: Tab): void {
  const { state, sitting, attempts } = requests[tab];
  if (state !== "sent") return;
  held = put(held, sitting - 1, Math.max(held[sitting - 1], attempts));
  requests = put(requests, tab, { state: "arrived", sitting, attempts });
}
/** @fair */
export function isAnswered(tab: Tab): void {
  const { state, sitting, attempts } = requests[tab];
  if (state !== "arrived") return;
  requests = put(requests, tab, NONE);
  if (MARKS_ONLY_ITS_OWN) {
    const run = base(tab);
    if (run) change(tab, runOf(withSent(saved(run), String(sitting), "step", attempts)));
    else shown = put(shown, tab, stored);
  } else {
    change(tab, { ...stored, sent: attempts });
  }
}

export function noAnswerIsLost(): boolean {
  return stored.attempts === given[stored.sitting - 1];
}
export function noAnswerGoesToAnotherStudent(): boolean {
  return !mixed;
}
export function theResultsHaveWhatThePageThinksTheyHave(): boolean {
  return held[stored.sitting - 1] >= stored.sent;
}
/** @eventuallyAlways */
export function theLastAnswerGetsThere(): boolean {
  return held[stored.sitting - 1] === stored.attempts;
}
