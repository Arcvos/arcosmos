// Server functions for the labs (/labs). The labs' activities run in the browser, on the
// instruments' own server functions; what is here is what a student mustn't be handed: the
// instructor's keys (lab-keys.ts), which never enter the browser's bundle. Check after
// changing that: build, then search dist/client for a key's text.
import { createServerFn } from "@tanstack/react-start";
import type { Classroom } from "api/rpc";
import { labOf } from "#/lib/labs";
import { classroomApi } from "./api";
import { keyTo } from "./lab-keys";
import { sessionCookie } from "./session";

/** A key, or why not, as the API's own errors are shaped. */
type KeyResult =
  | { data: { keys: Record<string, string> }; error?: undefined }
  | { error: { code: string; message: string }; data?: undefined };

/**
 * The instructor's key to one activity: each step's full answer, by step id. Only for an
 * approved instructor (`pnpm ingest instructor`), which the API checks with their session.
 * `{ data }`, or `{ error }` as the API's own errors are shaped.
 */
export const labKey = createServerFn({ method: "GET" })
  .validator((input: { lab: string; activity: string }) => input)
  .handler(async ({ data: { lab, activity } }): Promise<KeyResult> => {
    const session = sessionCookie();
    if (!session) {
      return { error: { code: "sign_in_required", message: "Sign in to open the key." } };
    }
    const res = await classroomApi({ session }).$get();
    const body = (await res.json()) as
      | { data: Classroom; error?: undefined }
      | { error: { code: string; message: string }; data?: undefined };
    if (body.error) return { error: { code: body.error.code, message: body.error.message } };
    if (!body.data.instructor) {
      return {
        error: {
          code: "instructor_required",
          message: "The keys are for instructors, and this account isn't set up as one yet.",
        },
      };
    }
    const keys = labOf(lab) && keyTo(lab, activity);
    if (!keys) return { error: { code: "not_found", message: "There is no such activity." } };
    return { data: { keys } };
  });
