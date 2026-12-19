// A picked star's object and its classifications, asked for as it's picked: what its portrait
// is drawn from (gaia/CloseUp.tsx), and whether it can be drawn beside the Sun.
import { useEffect, useRef, useState } from "react";
import type { ApiCall } from "#/components/apps/ApiCallsSheet";
import { outcomeOf, type Drawn, type Outcome } from "#/components/apps/sizes/outcome";
import type { ObjectWithTypes } from "#/server/object-keys";

/** What asking for an object and its classifications came to. */
export type Answer =
  | { id: string; status: "pending" }
  | { id: string; status: "error"; message: string }
  | {
      id: string;
      status: "found";
      body: Exclude<ObjectWithTypes["object"], { error: unknown }>;
      classifications: ObjectWithTypes["classifications"];
    };

/**
 * An object and its classifications, asked for whenever `id` changes, and kept while it's
 * null. `ask` is the app's own server function, so its requests carry the app's label. Its
 * calls are listed by `label`.
 */
export function useStarObject(
  ask: (input: { data: { id: string } }) => Promise<ObjectWithTypes>,
  id: string | null,
  label: string,
) {
  const [held, setHeld] = useState<{ answer: Answer; calls: ApiCall[] } | null>(null);
  const [tries, setTries] = useState(0);
  const heldRef = useRef(held);
  heldRef.current = held;

  useEffect(() => {
    const last = heldRef.current?.answer;
    if (id === null || (last?.id === id && last.status === "found")) return;
    let live = true;
    setHeld({ answer: { id, status: "pending" }, calls: [] });
    ask({ data: { id } })
      .then(({ object, classifications }) => {
        if (!live) return;
        setHeld({
          answer:
            "error" in object
              ? { id, status: "error", message: object.error.message }
              : { id, status: "found", body: object, classifications },
          calls: [
            { label, path: `/objects/${id}`, body: object },
            {
              label: `${label} types`,
              path: `/objects/${id}/classifications`,
              body: classifications,
            },
          ],
        });
      })
      .catch((error: unknown) => {
        console.error(error);
        if (!live) return;
        const message = "The app couldn't reach the Arcosmos API.";
        setHeld({ answer: { id, status: "error", message }, calls: [] });
      });
    return () => {
      live = false;
    };
  }, [ask, id, label, tries]);

  // The last one's, until the effect above asks for this one's.
  const current = held?.answer.id === id ? held : null;
  const answer = current?.answer ?? null;
  return {
    answer,
    calls: current?.calls ?? [],
    retry: () => {
      if (answer?.status === "error") setTries((n) => n + 1);
    },
  };
}

/** An object as the size comparison would draw it, or why it can't (sizes/outcome.ts). */
export function sizeOf({
  id,
  body,
  classifications,
}: Extract<Answer, { status: "found" }>): Outcome {
  return outcomeOf({ query: id, object: body, classifications });
}

/**
 * A star beside the Sun: what the size comparison draws it as, "pending" until that's known,
 * and null where it has no radius, or its object didn't load.
 */
export type BesideSun = Drawn | "pending" | null;

/**
 * What a picked star's "Beside the Sun" button opens on, which is also whether there is one:
 * decided by the comparison itself, so the button never leads to its "No radius is known".
 * `id` is the star's object, if it has one: pending from the moment it's known.
 */
export function besideSunOf(id: string | null, answer: Answer | null): BesideSun {
  if (id === null) return null;
  if (answer === null || answer.status === "pending") return "pending";
  if (answer.status === "error") return null;
  const size = sizeOf(answer);
  return size.kind === "body" ? size : null;
}
