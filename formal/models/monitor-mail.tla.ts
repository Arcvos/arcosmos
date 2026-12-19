// An alert whose email can't be sent is sent by a later run: none is lost, sent twice or out of
// order. The real advance() and withUnsent(), beside a monitor whose mail always works.
// @models monitor/src/alerts.ts advance withUnsent
// @models monitor/src/index.ts withUnsent transitions
// @control KEEPS_WHAT_WASNT_SENT=false breaks everyAlertIsSentOrWaiting
//
// A run whose email failed saved nothing, for the next run to find the same change. If the
// check had recovered by then, there was no change to find, and the outage went untold.
import { advance, withUnsent, type CheckResult, type States, type Transition } from "../../monitor/src/alerts.ts";
const KEEPS_WHAT_WASNT_SENT = true;

type ByCheck = { api: string; fresh: string };

let states: States = {}; // KV
let perfect: States = {}; // the same, where every email goes
let sent: ByCheck = { api: "", fresh: "" };
let due: ByCheck = { api: "", fresh: "" };

const add = (log: ByCheck, transitions: Transition[]) =>
  transitions.reduce((l, t) => ({ ...l, [t.check]: l[t.check as "api" | "fresh"] + t.kind[0] }), log);

/** scheduled(): `fresh` is a check that runs hourly. */
export function run(api: boolean, fresh: "ok" | "fails" | "notRun", mailWorks: boolean): void {
  const results: CheckResult[] = [{ check: "api", ok: api, detail: "" }];
  if (fresh !== "notRun") results.push({ check: "fresh", ok: fresh === "ok", detail: "" });

  const ideal = advance(perfect, results, new Date(0));
  perfect = ideal.states;
  due = add(due, ideal.transitions);

  const { states: next, transitions } = advance(states, results, new Date(0));
  if (transitions.length === 0 || mailWorks) {
    sent = add(sent, transitions);
    states = next;
  } else if (KEEPS_WHAT_WASNT_SENT) states = withUnsent(next, transitions);
}
/** @constraint */
export function shortOutages(): boolean {
  return (
    ["api", "fresh"].every((c) => (states[c]?.failures ?? 0) <= 3 && (perfect[c]?.failures ?? 0) <= 3) &&
    due.api.length <= 4 &&
    due.fresh.length <= 4
  );
}

const waiting = (check: string) => (states[check]?.unsent ?? []).map((t) => t.kind[0]).join("");
export function everyAlertIsSentOrWaiting(): boolean {
  return due.api === sent.api + waiting("api") && due.fresh === sent.fresh + waiting("fresh");
}
