// A student's answers to an activity. They stay in the browser: in the page, and in the
// tab's sessionStorage so a reload doesn't lose them. Nothing is sent anywhere, and closing
// the tab forgets them, which suits a shared lab computer. The report is how they leave.
import { useCallback, useEffect, useState } from "react";
import type { Outcome } from "./engine";

interface Saved {
  student: string;
  outcomes: Record<string, Outcome>;
}

const EMPTY: Saved = { student: "", outcomes: {} };

/** One entry per activity of a lab, named `<lab>/<activity>`. */
const storageKey = (activity: string) => `arcosmos.lab.${activity}`;

function read(activity: string): Saved {
  try {
    const raw = window.sessionStorage.getItem(storageKey(activity));
    const saved = raw ? (JSON.parse(raw) as Partial<Saved>) : null;
    if (saved && typeof saved.outcomes === "object" && saved.outcomes !== null) {
      return {
        student: typeof saved.student === "string" ? saved.student : "",
        outcomes: saved.outcomes,
      };
    }
  } catch {
    // No storage, or not ours: start empty.
  }
  return EMPTY;
}

/** The answers to an activity, named `<lab>/<activity>`; null for none. */
export function useAnswers(activity: string | null) {
  // Read after the first render, which the server made without them.
  const [state, setState] = useState<{ activity: string | null; saved: Saved }>({
    activity: null,
    saved: EMPTY,
  });
  useEffect(() => {
    setState({ activity, saved: activity ? read(activity) : EMPTY });
  }, [activity]);

  const update = useCallback(
    (change: (saved: Saved) => Saved) => {
      if (!activity) return;
      setState((now) => {
        const saved = change(now.activity === activity ? now.saved : read(activity));
        try {
          window.sessionStorage.setItem(storageKey(activity), JSON.stringify(saved));
        } catch {
          // Kept in the page only.
        }
        return { activity, saved };
      });
    },
    [activity],
  );

  const saved = state.activity === activity ? state.saved : EMPTY;
  return {
    student: saved.student,
    outcomes: saved.outcomes,
    /** Whether the saved answers have been read yet. */
    ready: state.activity === activity,
    setStudent: useCallback((student: string) => update((s) => ({ ...s, student })), [update]),
    /** Records a step's answer, counting it as one more try. */
    record: useCallback(
      (step: string, outcome: Omit<Outcome, "attempts">) =>
        update((s) => ({
          ...s,
          outcomes: {
            ...s.outcomes,
            [step]: { ...outcome, attempts: (s.outcomes[step]?.attempts ?? 0) + 1 },
          },
        })),
      [update],
    ),
    /** Forgets every answer, to start the activity over. */
    clear: useCallback(() => update(() => EMPTY), [update]),
  };
}
