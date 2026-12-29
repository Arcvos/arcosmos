import { createServerFn } from "@tanstack/react-start";
import { api, type AppLabel } from "./api";

/** The apps whose search boxes complete names, and the home page's request box. */
const APPS: ReadonlySet<AppLabel> = new Set([
  "home",
  "lookup",
  "system",
  "milky-way",
  "sizes",
  "hr",
  "habitable-zone",
]);

/** How many names a search box offers. */
const LIMIT = "8";

/** Letters and digits in a query: the API completes from two. */
export function completable(q: string) {
  return q.replace(/[^\p{L}\p{N}]/gu, "").length >= 2;
}

/**
 * Names that complete what someone is typing in an app's search box (GET /names), with the
 * app's label. Null on any error: completion is a convenience, and searching works without
 * it, but a failure isn't an answer to keep. The body's data is relayed as the API returns it.
 */
export const completeNames = createServerFn({ method: "GET" })
  .validator((input: { q: string; app: AppLabel }) => ({
    q: String(input.q ?? "")
      .trim()
      .slice(0, 100),
    app: APPS.has(input.app) ? input.app : ("lookup" as const),
  }))
  .handler(async ({ data: { q, app } }) => {
    if (!completable(q)) return [];
    try {
      const body = await (await api(app).names.$get({ query: { q, limit: LIMIT } })).json();
      return "data" in body ? body.data : null;
    } catch {
      return null;
    }
  });

export type NameCompletion = NonNullable<Awaited<ReturnType<typeof completeNames>>>[number];
