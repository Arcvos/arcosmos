// The monitor sends two emails for an outage, one when a check has failed twice running and
// one when it passes again, and none otherwise. The real advance(), with mail that works and
// checks that don't run every time.
// @models monitor/src/alerts.ts advance
// @control FAILURES_BEFORE_AN_EMAIL=3 breaks eachOutageIsTwoEmails
import { advance, type States } from "../../monitor/src/alerts.ts";

const FAILURES_BEFORE_AN_EMAIL = 2;

type Seen = "passed" | "failed" | "notRun";

let states: States = {};
let failedRuns = { api: 0, site: 0 };
let told = { api: false, site: false };
let wrong = false;

export function run(api: Seen, site: Seen): void {
  const results = [
    ...(api === "notRun" ? [] : [{ check: "api", ok: api === "passed", detail: "" }]),
    ...(site === "notRun" ? [] : [{ check: "site", ok: site === "passed", detail: "" }]),
  ];
  const { states: next, transitions } = advance(states, results, new Date(0));
  for (const check of ["api", "site"] as const) {
    const seen = check === "api" ? api : site;
    const sent = transitions.filter((t) => t.check === check);
    const failed = seen === "failed" ? failedRuns[check] + 1 : seen === "passed" ? 0 : failedRuns[check];
    const due =
      seen === "failed" && failed >= FAILURES_BEFORE_AN_EMAIL && !told[check] ? "failing"
      : seen === "passed" && told[check] ? "recovered"
      : null;
    if ((sent[0]?.kind ?? null) !== due || sent.length > 1) wrong = true;
    if (due !== null) told = { ...told, [check]: due === "failing" };
    failedRuns = { ...failedRuns, [check]: failed };
  }
  states = next;
}
/** @constraint */
export function shortOutages(): boolean {
  return failedRuns.api <= 4 && failedRuns.site <= 4;
}

export function eachOutageIsTwoEmails(): boolean {
  return !wrong;
}
