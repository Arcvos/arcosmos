// What the card says of a star searched for that the map doesn't draw as its own. A pick of the
// map's own stars is pick/nearbyStar.tsx's or pick/brightStar.tsx's, and the Gaia field's are in
// FieldStarDetails.tsx.
import type { CatalogInfo } from "api/rpc";
import { distanceFromSun, positionValues, type StarInfo } from "#/components/apps/pick/starInfo";
import { catalogValue, DerivedValue, kindOf } from "#/components/apps/pick/values";
import { UNKNOWN_COLOR } from "#/components/apps/nearby/stars";
import type { NearbyCenter } from "#/components/apps/nearby/types";

/** A star searched for that the map doesn't draw as its own (yet: its row may be loading). */
export function foundStarInfo(
  key: string,
  center: NearbyCenter,
  catalogs: CatalogInfo[],
): StarInfo {
  const from = catalogs.find((c) => c.id === center.source.catalog)?.name ?? center.source.catalog;
  const distance = `Derived by the API from ${from}'s parallax: 1000 / parallax.`;
  return {
    key,
    title: center.object.canonical_name,
    kind: kindOf(center.object.object_type),
    designation: null,
    listed: null,
    distance: distanceFromSun(center.distance_from_sun, distance),
    status: null,
    color: UNKNOWN_COLOR,
    objectId: center.object.id,
    measurable: false,
    planets: 0,
    keyValues: [],
    values: [
      { label: "Distance", value: <DerivedValue q={center.distance_from_sun} />, source: distance },
      ...positionValues(center.position, "As its catalog publishes it."),
      catalogValue(center.source, catalogs),
    ],
    notes: [],
  };
}
