// Server functions for the labs (/labs). The labs' activities run in the browser, on the
// instruments' own server functions; what is here is what a student mustn't be handed: the
// instructor's keys, which never enter the browser's bundle.
import { createServerFn } from "@tanstack/react-start";
import { keyTo } from "#/labs/hr/keys";
import { api } from "./api";
import { sessionCookie } from "./session";

/** The labs with keys, each by its id. */
const KEYS: Record<string, (activity: string) => Record<string, string> | null> = {
  hr: keyTo,
};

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
    const keys = KEYS[lab]?.(activity) ?? null;
    if (!keys) return { error: { code: "not_found", message: "There is no such activity." } };
    return { data: { keys } };
  });
