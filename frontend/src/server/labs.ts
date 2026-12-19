// Server functions for the labs (/labs). The labs' activities run in the browser, on the
// instruments' own server functions; what is here is what a student mustn't be handed: the
// instructor's keys, which never enter the browser's bundle.
import { createServerFn } from "@tanstack/react-start";
import { labOf } from "#/lib/labs";
import { api } from "./api";
import { sessionCookie } from "./session";

interface KeyModule {
  /** The key to one of the lab's activities, by step id, or null if it has no such activity. */
  keyTo: (activity: string) => Record<string, string> | null;
}

/**
 * The key to an activity of a lab, or null: from the lab's keys.ts, in the private repo's
 * checkout (lib/labs.ts). The glob is in here, where only the server function's handler
 * reaches it, so the browser's build drops it with the handler. Check after changing that:
 * build, then search dist/client for a key's text.
 */
function keyTo(lab: string, activity: string) {
  const keys = import.meta.glob<KeyModule>("../../private/labs/*/keys.ts", { eager: true });
  return keys[`../../private/labs/${lab}/keys.ts`]?.keyTo(activity) ?? null;
}

/** A key, or why not, as the API's own errors are shaped. */
type KeyResult =
  | { data: { keys: Record<string, string> }; error?: undefined }
  | { error: { code: string; message: string }; data?: undefined };

/**
 * The instructor's key to one activity: each step's full answer, by step id. Only for
 * someone signed in, which the API checks (GET /account, called with their session).
 * `{ data }`, or `{ error }` as the API's own errors are shaped.
 *
 * Any signed-in person gets it so far. Nothing yet tells an instructor from a student who
 * signs in; that comes with instructor accounts.
 */
export const labKey = createServerFn({ method: "GET" })
  .validator((input: { lab: string; activity: string }) => input)
  .handler(async ({ data: { lab, activity } }): Promise<KeyResult> => {
    const session = sessionCookie();
    if (!session) {
      return {
        error: { code: "sign_in_required", message: "Sign in to open the key." },
      };
    }
    const account = await api("labs", { session }).account.$get();
    if (!account.ok) {
      const body = await account.json();
      return "error" in body
        ? { error: { code: body.error.code, message: body.error.message } }
        : { error: { code: "unavailable", message: "Your account couldn't be checked." } };
    }
    const keys = labOf(lab) && keyTo(lab, activity);
    if (!keys) return { error: { code: "not_found", message: "There is no such activity." } };
    return { data: { keys } };
  });
