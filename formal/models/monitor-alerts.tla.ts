// The monitor sends two emails for an outage, one when a check has failed twice running and
// one when it passes again. Between them, what waits on a person (overdue data, `fresh:`,
// and SDK releases that differ) is emailed again each week, and nothing else is. The real advance(), with mail that works, checks that don't run every
// time, and a state saved as alerted before reminders were sent.
// @models monitor/src/alerts.ts advance REMIND_AFTER_DAYS
// @control FAILURES_BEFORE_AN_EMAIL=3 breaks everyEmailIsDue
// @control HALF_WEEKS_BETWEEN_REMINDERS=3 breaks everyEmailIsDue
import { advance, type States } from "../../monitor/src/alerts.ts";

const FAILURES_BEFORE_AN_EMAIL = 2;
const HALF_WEEKS_BETWEEN_REMINDERS = 2;
const HALF_WEEK_MS = 3.5 * 86_400_000;

type Seen = "passed" | "failed" | "notRun";

let states: States = {};
let clock = 0; // in half weeks
let failedRuns = { api: 0, "fresh:simbad": 0 };
let told = { api: false, "fresh:simbad": false };
let lastEmail = -1; // of fresh:simbad's outage; -1 when none is known of
let wrong = false;

/** The monitor as it was deployed: SIMBAD overdue and emailed about, with no time kept. */
export function alertedBeforeReminders(): void {
  if (clock > 0 || Object.keys(states).length > 0) return;
  states = { "fresh:simbad": { failures: 2, since: new Date(0).toISOString(), alerted: true } };
  failedRuns = { ...failedRuns, "fresh:simbad": 2 };
  told = { ...told, "fresh:simbad": true };
}

export function halfAWeekPasses(): void {
  clock += 1;
}

export function run(api: Seen, fresh: Seen): void {
  const results = [
    ...(api === "notRun" ? [] : [{ check: "api", ok: api === "passed", detail: "" }]),
    ...(fresh === "notRun" ? [] : [{ check: "fresh:simbad", ok: fresh === "passed", detail: "" }]),
  ];
  const { states: next, transitions } = advance(states, results, new Date(clock * HALF_WEEK_MS));
  for (const check of ["api", "fresh:simbad"] as const) {
    const seen = check === "api" ? api : fresh;
    const sent = transitions.filter((t) => t.check === check);
    // Past what alerts, the count changes nothing: held there, the states stay few.
    const failed = seen === "failed" ? Math.min(failedRuns[check] + 1, 3) : seen === "passed" ? 0 : failedRuns[check];
    const aWeekOn = lastEmail < 0 || clock - lastEmail >= HALF_WEEKS_BETWEEN_REMINDERS;
    const due =
      seen === "failed" && failed >= FAILURES_BEFORE_AN_EMAIL && !told[check] ? "failing"
      : seen === "failed" && told[check] && check === "fresh:simbad" && aWeekOn ? "reminder"
      : seen === "passed" && told[check] ? "recovered"
      : null;
    if ((sent[0]?.kind ?? null) !== due || sent.length > 1) wrong = true;
    if (due !== null) {
      told = { ...told, [check]: due !== "recovered" };
      if (check === "fresh:simbad") lastEmail = due === "recovered" ? -1 : clock;
    }
    failedRuns = { ...failedRuns, [check]: failed };
  }
  states = next;
}
/** @constraint */
export function shortOutages(): boolean {
  return clock <= 3 && (states.api?.failures ?? 0) <= 3 && (states["fresh:simbad"]?.failures ?? 0) <= 4;
}

export function everyEmailIsDue(): boolean {
  return !wrong;
}
