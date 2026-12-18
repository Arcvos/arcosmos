// What the card says of a picked star that is a row of the nearby-stars catalogs (CNS5 and
// GCNS), on any app's map or diagram of them.
import type { CatalogInfo } from "api/rpc";
import {
  designation,
  parallaxIsPoor,
  starColor,
  starName,
} from "#/components/apps/neighborhood/stars";
import type { NearbyStar } from "#/components/apps/neighborhood/types";
import { QuantityValue, type Quantity } from "#/components/apps/neighborhood/values";
import type { CardNote } from "#/components/apps/viewport/card";
import {
  derived,
  distanceFromSun,
  percent,
  positionValues,
  published,
  type StarInfo,
} from "./starInfo";
import { catalogValue, DerivedValue, kindOf } from "./values";

/** Its parallax's error as a share of it, or null without one. */
function parallaxShare(p: Quantity | null | undefined) {
  if (!p?.uncertainty || p.value <= 0) return null;
  return p.uncertainty.value / p.value;
}

/**
 * What each app does with a star's values, which its card says: the Gaia viewer draws each as a
 * point of light, the neighborhood as a disc, and the H–R diagram puts it at its color and
 * absolute magnitude.
 */
const DRAWN = {
  gaia: {
    color: "The map colors the star by it.",
    fromHip: "the map draws it by them. Its color is G − RP, not BP − RP.",
    noG: "It has no G magnitude, from Gaia or Hipparcos, so only its ring shows.",
  },
  map: {
    color: "The map colors the star by it.",
    fromHip: "the map draws it by them. Its color is G − RP, not BP − RP.",
    noG: "It has no G magnitude, from Gaia or Hipparcos, so the map draws it as an open circle.",
  },
  diagram: {
    color: "It places the star across the diagram.",
    fromHip:
      "the diagram places it by them: across, at the BP − RP of a main-sequence star at the temperature its G − RP gives.",
    noG: "It has no G magnitude, from Gaia or Hipparcos, so the diagram can't place it.",
  },
} as const;

/** A picked row of the nearby-stars catalogs, on the app that draws it. */
export function nearbyStarInfo(
  key: string,
  star: NearbyStar,
  catalogs: CatalogInfo[],
  on: keyof typeof DRAWN,
): StarInfo {
  const drawn = DRAWN[on];
  const { photometry: ph, object } = star;
  const from = catalogs.find((c) => c.id === star.source.catalog)?.name ?? star.source.catalog;
  // No Gaia G, but CNS5's from Hipparcos: shown in Gaia's place, and named as such.
  const fromHip = ph.g_mag === null && ph.g_mag_from_hip !== null;
  const share = parallaxShare(star.parallax);
  const title = starName(star);
  const other = object ? designation(star.designations) : null;

  const distance = `Derived by the API from ${from}'s parallax: 1000 / parallax.`;
  const absolute =
    "Derived by the API: G + 5 log₁₀(parallax / mas) − 10, with no extinction correction.";
  const g = fromHip ? `${from}'s estimate from Hipparcos photometry.` : `${from}'s, as published.`;
  const color = fromHip
    ? "CNS5's color from Hipparcos V and I. Not BP − RP: it spans about a third of BP − RP's range."
    : `Gaia's, as its catalog publishes it. ${drawn.color}`;
  const absoluteG = fromHip ? ph.absolute_g_mag_from_hip : ph.absolute_g_mag;

  const notes: CardNote[] = [];
  if (parallaxIsPoor(star)) {
    notes.push({
      tone: "warn",
      title: "Uncertain distance",
      text:
        share === null
          ? "Its parallax isn't positive, so 1000 / parallax, which places it, means nothing."
          : `Its parallax's error is ${percent(share)} of it, so 1000 / parallax, which places it, is biased.`,
    });
  }
  if (fromHip) {
    notes.push({
      tone: "warn",
      title: "Too bright for Gaia",
      text: `Its G and color are CNS5's estimates from Hipparcos photometry, not Gaia measurements, and ${drawn.fromHip}`,
    });
  } else if (ph.g_mag === null) {
    notes.push({
      tone: "warn",
      title: "No brightness",
      text: drawn.noG,
    });
  }
  if (!object) {
    notes.push({
      tone: "info",
      title: "A catalog row alone",
      text: "No Arcosmos object is linked to this row yet, so it has no page or portrait and can't be measured to.",
    });
  }

  return {
    key,
    title,
    kind: object ? kindOf(object.object_type) : "Star",
    designation: other !== title ? other : null,
    listed: null,
    distance: distanceFromSun(star.distance_from_sun, distance),
    status: null,
    color: starColor(ph.bp_rp?.value ?? null, ph.g_rp_from_hip?.value ?? null),
    objectId: object?.id ?? null,
    measurable: object !== null,
    planets: star.planet_count,
    besideSun: false,
    keyValues: [
      ...published(
        fromHip ? "G (Hipparcos)" : "Apparent G",
        fromHip ? ph.g_mag_from_hip : ph.g_mag,
        g,
      ),
      ...derived("Absolute G", absoluteG, absolute),
      ...published(
        fromHip ? "G − RP (Hip.)" : "BP − RP",
        fromHip ? ph.g_rp_from_hip : ph.bp_rp,
        color,
      ).map((v) => ({ ...v, swatch: true })),
    ],
    values: [
      { label: "Distance", value: <DerivedValue q={star.distance_from_sun} />, source: distance },
      {
        label: "Parallax",
        value: <QuantityValue q={star.parallax} />,
        source: "As its catalog publishes it.",
      },
      {
        label: fromHip ? "G (Hipparcos)" : "Apparent G",
        value: <QuantityValue q={fromHip ? ph.g_mag_from_hip : ph.g_mag} />,
        source: g,
      },
      { label: "Absolute G", value: <DerivedValue q={absoluteG} />, source: absolute },
      {
        label: fromHip ? "G − RP (Hip.)" : "BP − RP",
        value: <QuantityValue q={fromHip ? ph.g_rp_from_hip : ph.bp_rp} />,
        source: color,
      },
      ...positionValues(
        star.position,
        "As its catalog publishes it, with no proper motion applied.",
      ),
      {
        label: "Planets",
        value: star.planet_count,
        source: "The NASA Exoplanet Archive's planets for this star.",
      },
      catalogValue(star.source, catalogs),
    ],
    notes,
  };
}
