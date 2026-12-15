// GET /objects/{query}/system and its answer's types, for server/system.ts.
//
// Kept apart from the server functions that use it: a type derived from a function there
// (`typeof fetchSystem`) counts as a use in the browser's build, which then keeps the
// function and ./api with it, and the build refuses ./api in the browser.
import { api, identifierParam, type AppLabel } from "./api";

/** GET /objects/{query}/system, as the API answers it, asked for by `app`. */
export async function fetchSystem(query: string, app: AppLabel = "system") {
  const res = await api(app).objects[":identifier"].system.$get({
    param: identifierParam(query),
  });
  return res.json();
}

export type SystemAnswer = Awaited<ReturnType<typeof fetchSystem>>;
export type FoundSystem = Exclude<SystemAnswer, { error: unknown }>;
