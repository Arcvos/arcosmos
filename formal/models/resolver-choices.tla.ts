// The batch resolver: a candidate chosen for an ambiguous line is asked for, and the line ends
// with the last one chosen, beside other lines' choices and a retry of the lines that failed.
// @models frontend/src/routes/apps/resolve.tsx choose retry setChoice current
// @models frontend/src/components/apps/resolve/ResultsView.tsx choicePending CandidatesRow
// @control A_CHOICE_PER_LINE=false breaks theLastChoiceWins
// @control RETRY_WAITS=false breaks aLineShownChoosingIsBeingAsked
//
// One choice was remembered for the whole list, so choosing on a second line opened the first
// again, and a retry dropped the answer of a choice on its way and left its line spinning.
const A_CHOICE_PER_LINE = true; // `choosing` is a map by line
const RETRY_WAITS = true; // retry() returns while a choice is on its way

type Line = 1 | 2;
type Candidate = "x" | "y";
type ByLine = { 1: Candidate | null; 2: Candidate | null };
const NONE: ByLine = { 1: null, 2: null };

let current = 0; // current.current, the run's number
let busy = false; // progress !== null
let aThirdLineFailed = true; // so the retry button shows
let choosing: ByLine = NONE;
let chosen: ByLine = NONE;
let lastClick: ByLine = NONE;
let sent: { run: number; line: Line; candidate: Candidate }[] = [];

/** A candidate's button, off while the list is busy or its line shows a choice on its way. */
export function choose(line: Line, candidate: Candidate): void {
  if (busy || chosen[line] !== null || choosing[line] !== null) return;
  if (sent.length >= 3) return; // bound: three requests in flight
  choosing = { ...(A_CHOICE_PER_LINE ? choosing : NONE), [line]: candidate };
  lastClick = { ...lastClick, [line]: candidate };
  sent = [...sent, { run: current, line, candidate }];
}
/** choose(), after its await: the candidate resolves, or the request fails. */
export function choiceAnswered(i: 0 | 1 | 2, ok: boolean): void {
  if (i >= sent.length) return;
  const { run, line, candidate } = sent[i];
  sent = sent.filter((_, j) => j !== i);
  if (current !== run) return;
  choosing = A_CHOICE_PER_LINE ? { ...choosing, [line]: null } : NONE;
  if (ok) chosen = { ...chosen, [line]: candidate };
}
export function retry(): void {
  if (busy || !aThirdLineFailed || current >= 1) return; // bound: one retry
  if (RETRY_WAITS && (choosing[1] !== null || choosing[2] !== null)) return;
  current = current + 1;
  busy = true;
}
/** sendAll(), after its batch returns. */
export function retryAnswered(): void {
  if (!busy) return;
  busy = false;
  aThirdLineFailed = false;
}

export function aLineShownChoosingIsBeingAsked(): boolean {
  const asked = (line: Line) =>
    choosing[line] === null || sent.some((s) => s.run === current && s.line === line);
  return asked(1) && asked(2);
}
/** With nothing on its way for a line, what it shows is the last candidate clicked. */
export function theLastChoiceWins(): boolean {
  const settled = (line: Line) =>
    chosen[line] === null || sent.some((s) => s.line === line) || chosen[line] === lastClick[line];
  return settled(1) && settled(2);
}
