// What a browser keeps of a student's run through an activity: in the tab's sessionStorage,
// so a reload doesn't lose it and closing the tab forgets it, which suits a shared lab
// computer. Where the professor lets students finish later, it's in localStorage instead: every
// tab shares it, and it's forgotten 30 days after it last changed. Where there is no storage,
// it's kept in the page.
//
// What's stored is the run, and a page only shows it. So each change is made to what is stored
// at that moment (latest), and two tabs never undo each other's answers.
import type { Outcome } from "./engine";

/** A student as they typed themselves, for a class that asks. */
export interface StudentName {
  first: string;
  last: string;
}

export const fullName = ({ first, last }: StudentName) => `${first} ${last}`;

export interface Saved {
  /** The name on the printed report. */
  student: string;
  outcomes: Record<string, Outcome>;
  /** The sitting these answers belong to, for an assignment: the id they are sent under. */
  sitting?: string;
  /** The name the class has for that sitting. Left out where it has none: their answers are anonymous. */
  name?: StudentName;
  /** Each step's attempts that the class's results have. */
  sent?: Record<string, number>;
  /** Kept in the browser for every tab, rather than in this one. */
  kept?: boolean;
}

/** How long a run kept in the browser stays there after it last changed. */
export const KEEP_DAYS = 30;

export const EMPTY: Saved = { student: "", outcomes: {} };

/**
 * The name a run is kept under: the activity, `<lab>/<activity>`, and for an assignment its
 * link's code, so two classes' answers never mix, nor with the activity done alone.
 */
export const runKey = (activity: string, code: string | null) =>
  `${PREFIX}${activity}${code ? `@${code}` : ""}`;

const PREFIX = "arcosmos.lab.";

/** What couldn't be stored, by key. */
const inPage = new Map<string, Saved>();

/** The run under a key: this tab's own, else the one the browser keeps for every tab. */
export function readSaved(key: string): Saved {
  return (
    inPage.get(key) ?? readFrom("sessionStorage", key) ?? readFrom("localStorage", key) ?? EMPTY
  );
}

type Place = "sessionStorage" | "localStorage";

function readFrom(place: Place, key: string): Saved | null {
  try {
    const raw = window[place].getItem(key);
    const saved = raw ? (JSON.parse(raw) as Partial<Saved> & { until?: number }) : null;
    if (saved && typeof saved.outcomes === "object" && saved.outcomes !== null) {
      if (place === "localStorage" && !(Number(saved.until) > Date.now())) return null;
      return {
        student: typeof saved.student === "string" ? saved.student : "",
        outcomes: withFirsts(saved.outcomes),
        ...(typeof saved.sitting === "string" && { sitting: saved.sitting }),
        ...(saved.name && { name: saved.name }),
        ...(saved.sent && { sent: saved.sent }),
        ...(place === "localStorage" && { kept: true }),
      };
    }
  } catch {
    // No storage, or not ours: there's nothing here.
  }
  return null;
}

/** Answers kept by an older page, which didn't keep each step's first one. */
function withFirsts(outcomes: Record<string, Partial<Outcome>>) {
  return Object.fromEntries(
    Object.entries(outcomes).map(([step, o]) => [
      step,
      { ...o, first: o.first ?? { answer: o.answer, verdict: o.verdict, data: o.data } } as Outcome,
    ]),
  );
}

export function writeSaved(key: string, saved: Saved) {
  try {
    if (saved.kept) {
      const until = Date.now() + KEEP_DAYS * 86_400_000;
      window.localStorage.setItem(key, JSON.stringify({ ...saved, until }));
      window.sessionStorage.removeItem(key);
    } else {
      window.sessionStorage.setItem(key, JSON.stringify(saved));
    }
    inPage.delete(key);
  } catch {
    inPage.set(key, saved);
  }
}

/** Removes a run from this browser. */
export function forgetSaved(key: string) {
  inPage.delete(key);
  for (const place of ["sessionStorage", "localStorage"] as const) {
    try {
      window[place].removeItem(key);
    } catch {
      // Nothing is stored there.
    }
  }
}

/** Removes every run whose time in this browser is over, whichever assignment it was for. */
export function forgetOld() {
  try {
    const { localStorage } = window;
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));
    for (const key of keys) {
      if (key?.startsWith(PREFIX) && !readFrom("localStorage", key)) localStorage.removeItem(key);
    }
  } catch {
    // Nothing is stored.
  }
}

/**
 * Puts a class's run where its professor now says: in the browser, or in this tab alone. A run
 * stays in its tab where the browser keeps another student's already.
 */
export function moveSaved(key: string, saved: Saved, kept: boolean): Saved {
  if (!saved.sitting || Boolean(saved.kept) === kept) return saved;
  if (kept && readFrom("localStorage", key)) return saved;
  const { kept: _, ...run } = saved;
  const moved = kept ? { ...run, kept } : run;
  if (!kept) forgetSaved(key);
  writeSaved(key, moved);
  return moved;
}

/**
 * The run a change is made to: what is stored now, which another tab may have changed since this
 * page last showed it (`shown`). Where nothing is stored any more, the page carries on with
 * its own. `replaced` when another student has started since: this page's change isn't theirs.
 */
export function latest(stored: Saved, shown: Saved | null) {
  const gone = !stored.sitting && !stored.student && Object.keys(stored.outcomes).length === 0;
  if (gone && shown) {
    const { kept: _, ...run } = shown;
    return { run, replaced: false };
  }
  return { run: stored, replaced: Boolean(shown?.sitting) && shown?.sitting !== stored.sitting };
}

/** A run once the class's results have a step's answer, unless it's another sitting's by now. */
export function withSent(saved: Saved, sitting: string, step: string, attempts: number): Saved {
  if (saved.sitting !== sitting) return saved;
  return { ...saved, sent: { ...saved.sent, [step]: Math.max(attempts, saved.sent?.[step] ?? 0) } };
}

/** A step answered more times than the class's results know of, or null: the next to send. */
export function nextUnsent(saved: Saved): { step: string; outcome: Outcome } | null {
  if (!saved.sitting) return null;
  for (const [step, outcome] of Object.entries(saved.outcomes)) {
    if (outcome.attempts > (saved.sent?.[step] ?? 0)) return { step, outcome };
  }
  return null;
}
