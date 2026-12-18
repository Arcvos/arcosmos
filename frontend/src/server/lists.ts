// The star lists' data (components/lists/): each list's rows, trimmed to what its table
// prints, since the page carries its data to the browser, and the catalogs they came from.
import { createServerFn } from "@tanstack/react-start";
import type { CatalogInfo } from "api/rpc";
import { catalogInProse } from "#/components/apps/format";
import {
  radiusEvidence,
  radiusMethodLabel,
  radiusText,
  starRadius,
} from "#/components/apps/sizes/radius";
import { LARGE_STARS } from "#/components/lists/large-stars";
import { LIST_LENGTH } from "#/components/lists/lists";
import { canonicalPairKey, pairSide } from "#/lib/object-paths";
import { api, apiOrigin } from "./api";
import { fetchObject } from "./object-keys";
import { objectKeysOf } from "./object-pages";

/**
 * Each star's comparison with the Sun by its page's own key (/compare/sun-vs-antares), so the
 * list links the page itself rather than the app's query, which moves there. Null for every
 * star when the keys can't be found: the list then links the query.
 */
async function withComparisons<
  T extends { object: { id: string; canonical_name: string }; value: number },
>(rows: T[]): Promise<(T & { compare: string | null })[]> {
  let keys: Map<string, string> | null = null;
  try {
    keys = await objectKeysOf(
      rows.map((r) => r.object),
      "lists",
    );
  } catch (err) {
    console.error("The largest stars' page keys couldn't be found:", err);
  }
  return rows.map((row) => {
    const key = keys?.get(row.object.id);
    const compare = key
      ? canonicalPairKey(["sun", pairSide(key, row.object.id)], [1, row.value])
      : null;
    return { ...row, compare };
  });
}

/** An answer's body, or the error it carries as an exception, for the page's error state. */
function dataOf<T>(body: T): Exclude<T, { error: unknown }> {
  if (typeof body === "object" && body !== null && "error" in body) {
    const { error } = body as { error: { message: string } };
    throw new Error(error.message);
  }
  return body as Exclude<T, { error: unknown }>;
}

/**
 * The stars nearest the Sun, nearest first: the nearby-stars table's first rows
 * (GET /stars, sorted by distance), less the Sun's own.
 */
export const nearestStars = createServerFn({ method: "GET" }).handler(async () => {
  const res = await api("lists").stars.$get({
    query: { sort: "distance", limit: String(LIST_LENGTH + 1) },
  });
  const body = dataOf(await res.json());
  const rows = body.data
    .filter((star) => star.distance_from_sun.value > 0)
    .slice(0, LIST_LENGTH)
    .map((star) => ({
      key: `${star.source.catalog}:${star.source.record}`,
      object: star.object && {
        id: star.object.id,
        canonical_name: star.object.canonical_name,
        object_type: star.object.object_type,
      },
      cns5: star.designations.cns5,
      distance: star.distance_from_sun,
      parallax: star.parallax,
      g: star.photometry.g_mag?.value ?? null,
      gFromHip: star.photometry.g_mag_from_hip?.value ?? null,
      planets: star.planet_count,
    }));
  return {
    origin: apiOrigin(),
    rows,
    total: body.metadata.page.total,
    catalogs: body.metadata.catalogs,
  };
});

/**
 * The brightest stars Hipparcos measured, brightest first (GET /stars/bright), each at the
 * API's distance from the Sun, the one its object page gives.
 */
export const brightestStars = createServerFn({ method: "GET" }).handler(async () => {
  const res = await api("lists").stars.bright.$get({ query: { limit: String(LIST_LENGTH) } });
  const body = dataOf(await res.json());
  const rows = body.data.map((star) => ({
    hip: star.hip,
    object: star.object && {
      id: star.object.id,
      canonical_name: star.object.canonical_name,
      object_type: star.object.object_type,
    },
    hp: star.photometry.hp_mag,
    bv: star.photometry.b_v,
    parallax: star.parallax,
    distance: star.distance_from_sun && {
      value: star.distance_from_sun.value,
      unit: star.distance_from_sun.unit,
      uncertainty: star.distance_from_sun.uncertainty,
    },
  }));
  return {
    origin: apiOrigin(),
    rows,
    total: body.metadata.page.total,
    catalogs: body.metadata.catalogs,
  };
});

/**
 * The stars of LARGE_STARS that have a radius other than a model's, largest first, each with
 * the radius the lookup shows (starRadius) and how it is known. A star that doesn't resolve,
 * or has only a model radius, is left out.
 */
export const largestStars = createServerFn({ method: "GET" }).handler(async () => {
  const answers = await Promise.all(
    LARGE_STARS.map(async (star) => ({ star, body: await fetchObject("lists", star.q) })),
  );
  if (answers.every(({ body }) => "error" in body)) dataOf(answers[0].body);

  const catalogs = new Map<string, CatalogInfo>();
  const seen = new Set<string>();
  const rows = [];
  for (const { star, body } of answers) {
    if (!("data" in body) || seen.has(body.data.id)) continue;
    const object = body.data;
    const radius = starRadius(object, { sun: false, whiteDwarf: false });
    if (radius?.kind !== "derived" && radius?.kind !== "published") continue;
    seen.add(object.id);

    const all = body.metadata.catalogs;
    const used =
      radius.kind === "derived"
        ? radius.derived.inputs.map((m) => m.source.catalog)
        : [radius.measurement.source.catalog];
    for (const id of used) {
      const info = all.find((c) => c.id === id);
      if (info) catalogs.set(id, info);
    }
    rows.push({
      object: {
        id: object.id,
        canonical_name: object.canonical_name,
        object_type: object.object_type,
      },
      known: star.known ?? null,
      value: radius.value,
      text: radiusText(radius),
      ...(radius.kind === "derived"
        ? {
            evidence: radiusEvidence(radius.derived),
            // The badge says whether it was estimated or inferred.
            how: radiusMethodLabel(radius.derived).replace(/^(estimated|inferred), /, ""),
            reference: null,
          }
        : {
            evidence: "published" as const,
            how: `in ${catalogInProse(radius.measurement.source.catalog, all)}`,
            reference: radius.measurement.reference ?? null,
          }),
    });
  }
  rows.sort((a, b) => b.value - a.value);
  return {
    origin: apiOrigin(),
    rows: await withComparisons(rows),
    candidates: LARGE_STARS.length,
    catalogs: [...catalogs.values()],
  };
});
