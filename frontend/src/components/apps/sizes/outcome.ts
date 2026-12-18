// What one side of a size comparison comes to: a star or a planet with a radius and a look
// to draw it with, or why it can't be drawn. The size comparison and the scale instrument
// read the API's answers through it.
import type { Candidate, CatalogInfo, Suggestion } from "api/rpc";
import { catalogShortName, objectTypeLabel } from "#/components/apps/format";
import type { ObjectData } from "#/components/apps/lookup/types";
import { portraitWithEstimate, type Estimate } from "#/components/apps/portrait/estimate";
import { isSun, isWhiteDwarf } from "#/components/apps/portrait/portrait";
import type { BodyLook } from "#/components/apps/portrait/renderer";
import { inProse } from "#/components/apps/head-text";
import type { compareSizes } from "#/server/sizes";
import { planetSpec } from "./planet";
import type { ComparedBody } from "./SizeCanvas";
import {
  EARTH_RADIUS_KM,
  SOLAR_RADIUS_KM,
  missingPlanetRadiusReason,
  missingRadiusReason,
  modelPipeline,
  planetRadius,
  radiusEvidence,
  radiusText,
  ratioAbout,
  starRadius,
  type Radius,
} from "./radius";

/** One side as the API answered it: its object and, once it resolved, its classifications. */
export type Side = Awaited<ReturnType<typeof compareSizes>>["stars"][number];

/** What one side of the comparison came to: a star or a planet with a radius, or why not. */
export type Outcome =
  | {
      kind: "body";
      object: ObjectData;
      catalogs: CatalogInfo[];
      radius: Radius;
      look: BodyLook;
      /** What a star is drawn as where no type is published (portrait/estimate.ts), else null. */
      estimate: Estimate | null;
    }
  | {
      kind: "problem";
      query: string;
      title: string;
      text?: string;
      candidates?: Candidate[];
      /** Names that look like a query nothing matched, offered as "Did you mean". */
      suggestions?: Suggestion[];
    };

/** A side that can be drawn. */
export type Drawn = Extract<Outcome, { kind: "body" }>;

export function outcomeOf(side: Side): Outcome {
  const { query, object: body } = side;
  if ("error" in body) {
    const error = body.error;
    if (error.code === "ambiguous_identifier") {
      return {
        kind: "problem",
        query,
        title: `“${query}” names several objects`,
        text: "Pick the one you mean:",
        candidates: error.details.candidates,
      };
    }
    if (error.code === "not_found") {
      return {
        kind: "problem",
        query,
        title: `No object is known by “${query}”`,
        text: "Names are matched ignoring case, spacing, punctuation and common spelling variants. Designations need their catalog prefix, such as HD 10700.",
        suggestions: error.details?.suggestions,
      };
    }
    return {
      kind: "problem",
      query,
      title: `“${query}” couldn't be looked up`,
      text: error.message,
    };
  }
  const object = body.data;
  const catalogs = body.metadata.catalogs;
  const name = object.canonical_name;
  if (object.object_type === "planet") {
    const radius = planetRadius(object);
    if (!radius) {
      return {
        kind: "problem",
        query,
        title: `${name}'s size hasn't been measured`,
        text: missingPlanetRadiusReason(object),
      };
    }
    const planet = planetSpec(object, (radius.value * SOLAR_RADIUS_KM) / EARTH_RADIUS_KM);
    return {
      kind: "body",
      object,
      catalogs,
      radius,
      look: { kind: "planet", planet },
      estimate: null,
    };
  }
  const classifications =
    side.classifications && "data" in side.classifications ? side.classifications.data : [];
  const { portrait, estimate } = portraitWithEstimate(object, classifications, (id) =>
    catalogShortName(id, catalogs),
  );
  const whiteDwarf = isWhiteDwarf(portrait);
  const radius = starRadius(object, { sun: isSun(object), whiteDwarf });
  if (portrait?.kind !== "stars") {
    const type = objectTypeLabel(object.object_type).toLowerCase();
    return {
      kind: "problem",
      query,
      title: `${name} isn't a star or a planet`,
      text:
        object.object_type === null
          ? "No catalog says what kind of object it is. The comparison draws stars and planets."
          : `It's ${withArticle(type)}. The comparison draws stars and planets.`,
    };
  }
  if (!radius) {
    return {
      kind: "problem",
      query,
      title: `No radius is known for ${name}`,
      text: missingRadiusReason(object, { whiteDwarf }),
    };
  }
  return {
    kind: "body",
    object,
    catalogs,
    radius,
    look: { kind: "star", star: portrait.stars[0] },
    estimate,
  };
}

function withArticle(text: string) {
  return `${/^[aeiou]/i.test(text) ? "an" : "a"} ${text}`;
}

/** How two bodies compare: "Betelgeuse is about 790 times as wide as the Sun." */
export function comparisonSentence(first: Drawn, second: Drawn) {
  const [larger, smaller] =
    first.radius.value >= second.radius.value ? [first, second] : [second, first];
  const largerName = inProse(larger.object.canonical_name, true);
  const smallerName = inProse(smaller.object.canonical_name);
  if (larger.radius.value === smaller.radius.value) {
    return `${largerName} and ${smallerName} are the same size.`;
  }
  return `${largerName} is about ${ratioAbout(larger.radius, smaller.radius)} times as wide as ${smallerName}.`;
}

/** A body as the drawing labels and draws it. */
export function comparedBody(o: Drawn): ComparedBody {
  return { name: o.object.canonical_name, radius: radiusLine(o.radius), look: o.look };
}

/** The radius as one string: "694 ± 88 R☉". */
export function radiusLine(r: Radius) {
  const { value, uncertainty } = radiusText(r);
  return uncertainty ? `${value} ${uncertainty}` : value;
}

/** Where a radius comes from, for its tooltip, or beside it. */
export function radiusSource(r: Radius, catalogs: CatalogInfo[]) {
  switch (r.kind) {
    case "sun":
      return "The unit: the IAU's nominal solar radius (2015 Resolution B3)";
    case "derived":
      return DERIVED_SOURCE[radiusEvidence(r.derived)](
        r.derived.method.endsWith("_distance") ? "a published distance" : "its parallax",
      );
    case "published": {
      const { catalog, release } = r.measurement.source;
      return `${catalogShortName(catalog, catalogs)}${release ? ` ${release}` : ""}, as published`;
    }
    case "model":
      return `A model estimate, not a measurement: ${modelPipeline(r.measurement)}'s radius from ${catalogShortName(r.measurement.source.catalog, catalogs)}, fitted with stellar models. No measured or estimated angular diameter is known. Printed as published, with the fit's 16th and 84th percentiles.`;
  }
}

/** Where a derived radius comes from, for its tooltip, given where its distance comes from. */
const DERIVED_SOURCE = {
  measured: (distance: string) =>
    `Computed by Arcosmos from its measured angular diameter and ${distance}, and rounded to its uncertainty.`,
  estimated: (distance: string) =>
    `An estimate: computed by Arcosmos from the angular diameter JSDC estimates from its brightness and spectral type, and ${distance}, rounded to its uncertainty. No measured diameter is known.`,
  inferred: () =>
    "Inferred, not measured: computed by Arcosmos with the Stefan–Boltzmann law from the luminosity and temperature a publication gives. No one has measured its angular size, and published values for such stars differ widely.",
};
