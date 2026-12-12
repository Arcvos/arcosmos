// Object, system and comparison pages (lib/object-paths.ts) for lists of names, for the
// sitemap and for links that go to a page by its own address. Each name is resolved, then
// each object's key is found by the rule objectKey (server/object-keys.ts) follows for one:
// its name's slug where the slug's words resolve back to it, else its id. Here both steps go
// in batches, so a few hundred names take a few requests.

import {
  pairKey,
  pairSide,
  queryOfKey,
  sectionOf,
  slugOf,
  type ObjectPath,
} from "#/lib/object-paths";
import { isComputedGaiaId } from "#/lib/site";
import { api, type AppLabel } from "./api";
import { BATCH_SIZE } from "./resolve";

interface Summary {
  id: string;
  canonical_name: string;
  object_type: string | null;
}

/** The object each query resolves to, by the query; those that don't resolve are left out. */
async function resolveAll(queries: string[], app: AppLabel): Promise<Map<string, Summary>> {
  const batches: string[][] = [];
  for (let i = 0; i < queries.length; i += BATCH_SIZE) {
    batches.push(queries.slice(i, i + BATCH_SIZE));
  }
  const found = new Map<string, Summary>();
  const bodies = await Promise.all(
    batches.map(async (identifiers) => {
      const res = await api(app).objects.resolve.$post({ json: { identifiers } });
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

/** An object a name resolved to, with its page's place. */
interface Keyed extends ObjectPath {
  id: string;
  name: string;
}

/**
 * The object each name resolves to, with its page's section and key, by the name. A name that
 * doesn't resolve, or resolves to a Gaia source with no row of its own (whose page is kept out
 * of search), is left out.
 */
async function keysOf(names: string[], app: AppLabel = "sitemap"): Promise<Map<string, Keyed>> {
  const resolved = await resolveAll([...new Set(names)], app);
  const objects = new Map<string, Summary>();
  for (const object of resolved.values()) {
    if (!isComputedGaiaId(object.id)) objects.set(object.id, object);
  }
  const slugs = new Map([...objects.values()].map((o) => [o.id, slugOf(o.canonical_name)]));
  const queries = [...new Set([...slugs.values()].filter(Boolean).map(queryOfKey))];
  const back = await resolveAll(queries, app);
  const keyed = new Map<string, Keyed>();
  for (const [name, object] of resolved) {
    if (!objects.has(object.id)) continue;
    const slug = slugs.get(object.id) ?? "";
    const named = slug && back.get(queryOfKey(slug))?.id === object.id;
    keyed.set(name, {
      id: object.id,
      name: object.canonical_name,
      section: sectionOf(object.object_type),
      key: named ? slug : object.id,
    });
  }
  return keyed;
}

/** The pages of the objects the names resolve to, each object once, in the names' order. */
export async function objectPagesOf(names: string[]): Promise<ObjectPath[]> {
  const keyed = await keysOf(names);
  const pages = new Map<string, ObjectPath>();
  for (const name of names) {
    const page = keyed.get(name);
    if (page && !pages.has(page.id)) pages.set(page.id, { section: page.section, key: page.key });
  }
  return [...pages.values()];
}

/**
 * The paths of the systems the names resolve to (/systems/trappist-1), each once. A system's
 * page is keyed by the object it goes by, as an object's page is; each name should be that
 * object, as lib/notable-objects.ts's are, or its path moves on to the system's own.
 */
export async function systemPagesOf(names: string[]): Promise<string[]> {
  const keyed = await keysOf(names);
  const paths = names.flatMap((name) => {
    const page = keyed.get(name);
    return page ? [`/systems/${page.key}`] : [];
  });
  return [...new Set(paths)];
}

/**
 * The keys of objects already found (lib/object-paths.ts), by id: each name's slug where its
 * words resolve back to the object, else its id. One request for any number of objects.
 */
export async function objectKeysOf(
  objects: { id: string; canonical_name: string }[],
  app: AppLabel,
): Promise<Map<string, string>> {
  const slugs = new Map(objects.map((o) => [o.id, slugOf(o.canonical_name)]));
  const queries = [...new Set([...slugs.values()].filter(Boolean).map(queryOfKey))];
  const back = await resolveAll(queries, app);
  return new Map(
    objects.map((o) => {
      const slug = slugs.get(o.id) ?? "";
      return [o.id, slug && back.get(queryOfKey(slug))?.id === o.id ? slug : o.id];
    }),
  );
}

/** A comparison's page, with its two objects as drawn. */
export interface ComparisonPage {
  path: string;
  objects: [{ id: string; name: string }, { id: string; name: string }];
}

/**
 * The comparison of each pair of names, with its objects, in the order given: null for a
 * pair with a name that doesn't resolve. comparisonPagesOf's pages, for links that name what
 * they compare.
 */
export async function comparisonsOf(
  pairs: [string, string][],
  app: AppLabel,
): Promise<(ComparisonPage | null)[]> {
  const keyed = await keysOf(pairs.flat(), app);
  return pairs.map(([a, b]) => {
    const first = keyed.get(a);
    const second = keyed.get(b);
    if (!first || !second) return null;
    return {
      path: `/compare/${pairKey(pairSide(first.key, first.id), pairSide(second.key, second.id))}`,
      objects: [
        { id: first.id, name: first.name },
        { id: second.id, name: second.name },
      ],
    };
  });
}

/**
 * The paths of the comparisons of the pairs of names (/compare/sun-vs-betelgeuse), each once,
 * in the order given: lib/notable-objects.ts gives each the smaller first, as its page's
 * canonical address has it. A pair with a name that doesn't resolve is left out.
 */
export async function comparisonPagesOf(pairs: [string, string][]): Promise<string[]> {
  const keyed = await keysOf(pairs.flat());
  const paths = pairs.flatMap(([a, b]) => {
    const first = keyed.get(a);
    const second = keyed.get(b);
    if (!first || !second) return [];
    return [`/compare/${pairKey(pairSide(first.key, first.id), pairSide(second.key, second.id))}`];
  });
  return [...new Set(paths)];
}
