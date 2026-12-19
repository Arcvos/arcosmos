// The key an object goes by in the site's addresses (lib/object-paths.ts): its name's slug
// where the slug's words resolve back to it, else its id. Object pages (/stars/betelgeuse)
// and comparisons (/compare/sun-vs-betelgeuse) key each object the same way.

import { isObjectId, queryOfKey, slugOf } from "#/lib/object-paths";
import { api, identifierParam, type AppLabel } from "./api";

/** GET /objects/{query}, as the API answers it, on an app's behalf. */
export async function fetchObject(app: AppLabel, query: string) {
  const res = await api(app).objects[":identifier"].$get({ param: identifierParam(query) });
  return res.json();
}

/** An object as GET /objects/{query} answers it: its data, or the error. */
export type ObjectBody = Awaited<ReturnType<typeof fetchObject>>;

/**
 * What a picked star's picture is drawn from: GET /objects/{id} and its
 * GET /objects/{id}/classifications, requested together by the object's id. Each body is as
 * the API returns it.
 */
export async function fetchObjectWithTypes(app: AppLabel, id: string) {
  const [object, classifications] = await Promise.all([
    fetchObject(app, id),
    (async () => {
      const param = identifierParam(id);
      const res = await api(app).objects[":identifier"].classifications.$get({ param });
      return res.json();
    })(),
  ]);
  return { object, classifications };
}

/** An object and its classifications, each a body or its error. */
export type ObjectWithTypes = Awaited<ReturnType<typeof fetchObjectWithTypes>>;

/**
 * The key an object is known by: its name's slug when the slug's words resolve back to the
 * object, else its id. Checking costs one request, which the page's own request for the slug
 * then finds in the API's response cache.
 */
export async function objectKey(
  app: AppLabel,
  object: { id: string; canonical_name: string },
): Promise<string> {
  const slug = slugOf(object.canonical_name);
  if (!slug) return object.id;
  const found = await fetchObject(app, queryOfKey(slug));
  return "data" in found && found.data.id === object.id ? slug : object.id;
}

/**
 * Whether a key is the object's own slug. Only for an object the key itself resolved to: that
 * resolution is the check objectKey makes, so no request is needed.
 */
export function isOwnSlug(key: string, object: { canonical_name: string }): boolean {
  return !isObjectId(key) && slugOf(object.canonical_name) === key;
}
