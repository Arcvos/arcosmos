// Object pages (lib/object-paths.ts) for a list of names, for the sitemap. Each name is
// resolved, then each object's page is found by the rule verifiedPath (server/objects.ts)
// follows for one: its name's slug where the slug's words resolve back to it, else its id.
// Here both steps go in batches, so a few hundred names take a few requests.

import { queryOfKey, sectionOf, slugOf, type ObjectPath } from "#/lib/object-paths";
import { isComputedGaiaId } from "#/lib/site";
import { api } from "./api";
import { BATCH_SIZE } from "./resolve";

interface Summary {
  id: string;
  canonical_name: string;
  object_type: string | null;
}

/** The object each query resolves to, by the query; those that don't resolve are left out. */
async function resolveAll(queries: string[]): Promise<Map<string, Summary>> {
  const batches: string[][] = [];
  for (let i = 0; i < queries.length; i += BATCH_SIZE) {
    batches.push(queries.slice(i, i + BATCH_SIZE));
  }
  const found = new Map<string, Summary>();
  const bodies = await Promise.all(
    batches.map(async (identifiers) => {
      const res = await api("sitemap").objects.resolve.$post({ json: { identifiers } });
      return res.json();
    }),
  );
  for (const body of bodies) {
    if ("error" in body) throw new Error(`POST /objects/resolve: ${body.error.message}`);
    for (const entry of body.data) {
      if (entry.status === "resolved") found.set(entry.query, entry.object);
    }
  }
  return found;
}

/**
 * The pages of the objects the names resolve to, each object once, in the names' order. A
 * Gaia source with no row of its own is left out, as its page is kept out of search.
 */
export async function objectPagesOf(names: string[]): Promise<ObjectPath[]> {
  const resolved = await resolveAll(names);
  const objects = new Map<string, Summary>();
  for (const name of names) {
    const object = resolved.get(name);
    if (object && !isComputedGaiaId(object.id)) objects.set(object.id, object);
  }
  const slugs = new Map([...objects.values()].map((o) => [o.id, slugOf(o.canonical_name)]));
  const queries = [...new Set([...slugs.values()].filter(Boolean).map(queryOfKey))];
  const back = await resolveAll(queries);
  return [...objects.values()].map((object) => {
    const slug = slugs.get(object.id) ?? "";
    const named = slug && back.get(queryOfKey(slug))?.id === object.id;
    return { section: sectionOf(object.object_type), key: named ? slug : object.id };
  });
}
