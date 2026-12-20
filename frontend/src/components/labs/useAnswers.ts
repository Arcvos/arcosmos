// A student's answers to an activity. They stay in the browser (saved.ts), and on its own a
// lab sends nothing: the report is how answers leave. Done for a class (assignment.tsx), each
// answer is also sent to the class's results, and kept until it arrives: a failed one is
// tried again, and a reload picks up where it was.
import { useCallback, useEffect, useState } from "react";
import { useAssignment } from "./assignment";
import { nextOutcome, type Outcome } from "./engine";
import { EMPTY, nextUnsent, readSaved, runKey, writeSaved, type Saved } from "./saved";

/** How the class's results stand: they have every answer, some are on their way, or can't be. */
export type Sending = "sent" | "sending" | "failing" | "stopped";

/** How long before an answer that didn't arrive is sent again: longer each time, to a minute. */
const RETRY_MS = [2_000, 5_000, 15_000, 60_000];

/** The answers to an activity, named `<lab>/<activity>`; null for none. */
export function useAnswers(activity: string | null) {
  const assignment = useAssignment();
  const key = activity && runKey(activity, assignment?.code ?? null);

  // Read after the first render, which the server made without them.
  const [state, setState] = useState<{ key: string | null; saved: Saved }>({
    key: null,
    saved: EMPTY,
  });
  useEffect(() => {
    setState({ key, saved: key ? readSaved(key) : EMPTY });
  }, [key]);

  const update = useCallback(
    (change: (saved: Saved) => Saved) => {
      if (!key) return;
      setState((now) => {
        const saved = change(now.key === key ? now.saved : readSaved(key));
        writeSaved(key, saved);
        return { key, saved };
      });
    },
    [key],
  );

  const saved = state.key === key ? state.saved : EMPTY;

  // One answer at a time, the oldest step first. An answer changed on its way is sent again,
  // and the API keeps whichever had more tries.
  const save = assignment?.save;
  const { sitting } = saved;
  const unsent = save ? nextUnsent(saved) : null;
  const [failures, setFailures] = useState(0);
  const [stopped, setStopped] = useState(false);
  const step = unsent?.step;
  const outcome = unsent?.outcome;
  useEffect(() => {
    if (!save || !sitting || !step || !outcome || stopped) return;
    let current = true;
    const send = async () => {
      const result = await save(sitting, step, outcome).catch(() => "retry" as const);
      if (!current) return;
      if (result === "saved") {
        setFailures(0);
        update((s) => ({ ...s, sent: { ...s.sent, [step]: outcome.attempts } }));
      } else if (result === "stopped") {
        setStopped(true);
      } else {
        setFailures((n) => n + 1);
      }
    };
    const wait = failures === 0 ? 0 : RETRY_MS[Math.min(failures, RETRY_MS.length) - 1];
    const timer = window.setTimeout(() => void send(), wait);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [save, sitting, step, outcome, stopped, failures, update]);

  const sending: Sending = !unsent
    ? "sent"
    : stopped
      ? "stopped"
      : failures > 0
        ? "failing"
        : "sending";
  return {
    student: saved.student,
    /** Whether the class has the student's name, and so needs no report from them. */
    named: saved.name !== undefined,
    outcomes: saved.outcomes,
    /** Whether the saved answers have been read yet. */
    ready: state.key === key,
    /** Done for a class: whether its results have every answer. Null for a lab on its own. */
    sending: assignment ? sending : null,
    setStudent: useCallback((student: string) => update((s) => ({ ...s, student })), [update]),
    /** Records a step's answer, counting it as one more try. */
    record: useCallback(
      (id: string, checked: Omit<Outcome, "attempts" | "first">) =>
        update((s) => ({
          ...s,
          outcomes: { ...s.outcomes, [id]: nextOutcome(s.outcomes[id], checked) },
        })),
      [update],
    ),
    /** Forgets every answer, to start the activity over. */
    clear: useCallback(() => update(() => EMPTY), [update]),
  };
}
