// An alert whose email can't be sent is sent by a later run: none is lost, sent twice or out of
// order. The real advance() and withUnsent(), beside a monitor whose mail always works. The
// weekly reminders of overdue data depend on when mail works, so they are held to rules of
// their own: at most one waits, and none follows another email of its outage within a week.
// @models monitor/src/alerts.ts advance withUnsent REMIND_AFTER_DAYS
// @models monitor/src/index.ts withUnsent transitions
// @control KEEPS_WHAT_WASNT_SENT=false breaks everyAlertIsSentOrWaiting
// @control WEEKS_BETWEEN_EMAILS=2 breaks noReminderComesEarly
//
// A run whose email failed saved nothing, for the next run to find the same change. If the
// check had recovered by then, there was no change to find, and the outage went untold.
import { advance, withUnsent, type CheckResult, type States, type Transition } from "../../monitor/src/alerts.ts";
const KEEPS_WHAT_WASNT_SENT = true;
const WEEKS_BETWEEN_EMAILS = 1;
const WEEK_MS = 7 * 86_400_000;

const API = "api";
const FRESH = "fresh:simbad";
type ByCheck = { api: string; "fresh:simbad": string };

let clock = 0; // in weeks
let states: States = {}; // KV
let perfect: States = {}; // the same, where every email goes
let sent: ByCheck = { api: "", "fresh:simbad": "" };
let due: ByCheck = { api: "", "fresh:simbad": "" };
let lastSent = -1; // when an email of FRESH's outage last went; -1 before one has
let early = false;

const letters = (transitions: Transition[], check: string) =>
  transitions.filter((t) => t.check === check && t.kind !== "reminder").map((t) => t.kind[0]).join("");
const add = (log: ByCheck, transitions: Transition[]) => ({
  api: log.api + letters(transitions, API),
  "fresh:simbad": log[FRESH] + letters(transitions, FRESH),
});

export function aWeekPasses(): void {
  clock += 1;
}

/** scheduled(): `fresh` is a check that runs hourly. */
export function run(api: boolean, fresh: "ok" | "fails" | "notRun", mailWorks: boolean): void {
  const results: CheckResult[] = [{ check: API, ok: api, detail: "" }];
  if (fresh !== "notRun") results.push({ check: FRESH, ok: fresh === "ok", detail: "" });
  const now = new Date(clock * WEEK_MS);

  const ideal = advance(perfect, results, now);
  perfect = ideal.states;
  due = add(due, ideal.transitions);

  const { states: next, transitions } = advance(states, results, now);
  if (transitions.length === 0 || mailWorks) {
    sent = add(sent, transitions);
    states = next;
    for (const t of transitions.filter((t) => t.check === FRESH)) {
      if (t.kind === "reminder" && lastSent >= 0 && clock - lastSent < WEEKS_BETWEEN_EMAILS) early = true;
      lastSent = t.kind === "recovered" ? -1 : clock;
    }
  } else if (KEEPS_WHAT_WASNT_SENT) states = withUnsent(next, transitions);
}
/** @constraint */
export function shortOutages(): boolean {
  return (
    clock <= 2 &&
    [API, FRESH].every((c) => (states[c]?.failures ?? 0) <= 3 && (perfect[c]?.failures ?? 0) <= 3) &&
    due.api.length <= 1 &&
    due[FRESH].length <= 2
  );
}

export function everyAlertIsSentOrWaiting(): boolean {
  return (
    due.api === sent.api + letters(states[API]?.unsent ?? [], API) &&
    due[FRESH] === sent[FRESH] + letters(states[FRESH]?.unsent ?? [], FRESH)
  );
}

export function noRemindersPileUp(): boolean {
  return (states[FRESH]?.unsent ?? []).filter((t) => t.kind === "reminder").length <= 1;
}

export function noReminderComesEarly(): boolean {
  return !early;
}
