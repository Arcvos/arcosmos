// What a browser keeps of a student's run through an activity: in the tab's sessionStorage,
// so a reload doesn't lose it and closing the tab forgets it, which suits a shared lab
// computer. Where there is no storage, it's kept in the page.
import type { Outcome } from "./engine";

export interface Saved {
  student: string;
  outcomes: Record<string, Outcome>;
  /** The sitting these answers belong to, for an assignment: the id they are sent under. */
  sitting?: string;
  /** Each step's attempts that the class's results have. */
  sent?: Record<string, number>;
}

export const EMPTY: Saved = { student: "", outcomes: {} };

/**
 * The name a run is kept under: the activity, `<lab>/<activity>`, and for an assignment its
 * link's code, so two classes' answers never mix, nor with the activity done alone.
 */
export const runKey = (activity: string, code: string | null) =>
  `arcosmos.lab.${activity}${code ? `@${code}` : ""}`;

/** What couldn't be stored, by key. */
const inPage = new Map<string, Saved>();

export function readSaved(key: string): Saved {
  const kept = inPage.get(key);
  if (kept) return kept;
  try {
    const raw = window.sessionStorage.getItem(key);
    const saved = raw ? (JSON.parse(raw) as Partial<Saved>) : null;
    if (saved && typeof saved.outcomes === "object" && saved.outcomes !== null) {
      return {
        student: typeof saved.student === "string" ? saved.student : "",
        outcomes: withFirsts(saved.outcomes),
        ...(typeof saved.sitting === "string" && { sitting: saved.sitting }),
        ...(saved.sent && { sent: saved.sent }),
      };
    }
  } catch {
    // No storage, or not ours: start empty.
  }
  return EMPTY;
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
    window.sessionStorage.setItem(key, JSON.stringify(saved));
    inPage.delete(key);
  } catch {
    inPage.set(key, saved);
  }
}

/** A step answered more times than the class's results know of, or null: the next to send. */
export function nextUnsent(saved: Saved): { step: string; outcome: Outcome } | null {
  if (!saved.sitting) return null;
  for (const [step, outcome] of Object.entries(saved.outcomes)) {
    if (outcome.attempts > (saved.sent?.[step] ?? 0)) return { step, outcome };
  }
  return null;
}
