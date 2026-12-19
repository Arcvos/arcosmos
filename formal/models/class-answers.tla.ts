// A class's results end with each student's last answer, though a reply is lost, two sendings
// arrive out of order, or the student reloads the page; and they keep the first answer.
// @models frontend/src/components/labs/useAnswers.ts nextUnsent sent current stopped RETRY_MS
// @models frontend/src/components/labs/saved.ts nextUnsent writeSaved
// @models api/src/classroom/student.ts first_answer tries SaveAnswerSchema
// @control KEEPS_MORE_TRIES=false breaks theResultsHaveWhatThePageThinksTheyHave
// @control MARKS_WHAT_WAS_SENT=false FORGETS_OLD_REPLIES=false breaks theResultsHaveWhatThePageThinksTheyHave
// @control TRIES_AGAIN=false breaks theLastAnswerGetsThere
//
// One step of one sitting. An answer is its number: the student's first, second or third. The
// real nextUnsent() says what is left to send.
//
// Not held: once told that the assignment stopped taking answers, the page sends nothing more
// until it is loaded again, even if the professor takes answers again meanwhile.
import { nextUnsent, type Saved } from "../../frontend/src/components/labs/saved.ts";
const KEEPS_MORE_TRIES = true; // where excluded.tries > lab_answers.tries
const MARKS_WHAT_WAS_SENT = true; // sent: outcome.attempts, the answer that request carried
const FORGETS_OLD_REPLIES = true; // `current`, off once the answer has changed
const TRIES_AGAIN = true; // RETRY_MS

const ANSWERS = 3;
const LOSSES = 2;
type Request = "none" | "sent" | "arrived";
type N = 1 | 2 | 3;

let attempts = 0; // both in sessionStorage, so a reload keeps them
let sent = 0;
let waiting = 0; // the answer whose reply the page is waiting for
let requests: Request[] = ["none", "none", "none"]; // by the answer each carries
let lost = 0;
let held = { first: 0, last: 0 }; // lab_answers

const set = (n: N, r: Request) => (requests = requests.map((x, i) => (i === n - 1 ? r : x)));
const unsent = () => {
  const saved = {
    student: "",
    sitting: "s",
    outcomes: attempts > 0 ? { step: { attempts } } : {},
    sent: { step: sent },
  } as unknown as Saved;
  return nextUnsent(saved) !== null;
};

/** record(): the effect of the answer before it is undone, so its reply is ignored. */
export function answers(): void {
  if (attempts === ANSWERS) return;
  attempts = attempts + 1;
  waiting = 0;
}
export function reloads(): void {
  waiting = 0;
}
/** @fair */
export function sends(n: N): void {
  if (n !== attempts || waiting === n || !unsent()) return;
  waiting = n;
  set(n, "sent");
}
/** @fair */
export function arrives(n: N): void {
  if (requests[n - 1] !== "sent") return;
  if (held.first === 0) held = { first: 1, last: n };
  else if (!KEEPS_MORE_TRIES || n > held.last) held = { first: held.first, last: n };
  set(n, "arrived");
}
/** @fair */
export function isAnswered(n: N): void {
  if (requests[n - 1] !== "arrived") return;
  set(n, "none");
  if (FORGETS_OLD_REPLIES && waiting !== n) return;
  sent = MARKS_WHAT_WAS_SENT ? n : attempts;
  waiting = 0;
}
/** The request or its reply is lost, and the page sends again after a while. */
export function isLost(n: N): void {
  if (requests[n - 1] === "none" || lost === LOSSES) return;
  lost = lost + 1;
  set(n, "none");
  if (TRIES_AGAIN && waiting === n) waiting = 0;
}

export function theFirstAnswerIsKept(): boolean {
  return held.last === 0 || held.first === 1;
}
export function theResultsHaveWhatThePageThinksTheyHave(): boolean {
  return held.last >= sent;
}
/** @eventuallyAlways */
export function theLastAnswerGetsThere(): boolean {
  return held.last === attempts;
}
