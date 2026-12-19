// The instructor's keys to the labs, which a student mustn't be handed. Only server
// functions' handlers call this, so the browser's build drops it with them; the import below
// makes the build fail if anything else does. A module of its own, since two modules of
// server functions need it.
import "@tanstack/react-start/server-only";

interface KeyModule {
  /** The key to one of the lab's activities, by step id, or null if it has no such activity. */
  keyTo: (activity: string) => Record<string, string> | null;
}

const KEYS = import.meta.glob<KeyModule>("../../private/labs/*/keys.ts", { eager: true });

/**
 * The key to an activity of a lab, each step's full answer by step id, or null where there is
 * none: from the lab's keys.ts, in the private repo's checkout (lib/labs.ts).
 */
export function keyTo(lab: string, activity: string) {
  return KEYS[`../../private/labs/${lab}/keys.ts`]?.keyTo(activity) ?? null;
}
