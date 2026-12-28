// What the card says of one of the sky's brightest stars, from Hipparcos (GET /stars/bright).
import type { CatalogInfo } from "api/rpc";
import { derivedDistanceNote, distanceSource } from "#/components/apps/lookup/summary";
import { starColor } from "#/components/apps/nearby/stars";
import { QuantityValue } from "#/components/apps/pick/values";
import type { CardNote } from "#/components/apps/viewport/card";
import type { viewGaia } from "#/server/gaia";
import { derived, distanceFromSun, percent, positionValues, type StarInfo } from "./starInfo";
import { catalogValue, DerivedValue, kindOf } from "./values";

/** A star of GET /stars/bright. */
export type BrightStar = Exclude<
  Awaited<ReturnType<typeof viewGaia>>["bright"],
  { error: unknown }
>["data"][number];

/** Where an estimated G or BP − RP comes from, wherever one is shown. */
const ESTIMATE_SOURCE =
  "Estimated by the API from Hipparcos's Hp magnitude and colors, by Gaia EDR3's published relations between the two catalogs (Riello et al. 2021, A&A 649, A3). Not a Gaia measurement.";

/** Where the estimated G of a star Hipparcos saturated on comes from: its V. */
const FROM_V_SOURCE =
  "Estimated by the API from the star's V in SIMBAD and Hipparcos's B − V, by Gaia EDR3's published relation (Riello et al. 2021, A&A 649, A3). Hipparcos's own magnitude is too faint for a star this bright: its detector couldn't count the photons fast enough (Bohlin 2014). Not a Gaia measurement.";

/**
 * Where a bright star's distance comes from, in words. It's the one the star's own page gives:
 * the literature compilation's where it has one, else SIMBAD's parallax, else the most precise.
 */
function brightDistanceSource(star: BrightStar, catalogs: CatalogInfo[]) {
  const note = derivedDistanceNote(star.distance_from_sun, catalogs);
  if (!note) return "No catalog gives it a distance, nor a parallax at least 5 times its error.";
  return star.object ? `${note} Its own page gives the same.` : note;
}

/** Whether a bright star is placed by something other than Hipparcos's own parallax. */
function placedOtherwise(star: BrightStar) {
  const input = star.distance_from_sun?.inputs[0];
  return (
    input !== undefined &&
    !(input.quantity === "parallax" && input.unit === "mas" && input.value === star.parallax.value)
  );
}

/** What each app does with the estimates, which the card says. */
const DRAWN = {
  map: {
    absolute: "The map draws the star by it.",
    color: "The map colors the star by it.",
    note: "Stars this bright saturate Gaia's detectors, so its G and color are estimates from Hipparcos photometry. Gaia's own copy of it is hidden.",
  },
  diagram: {
    absolute: "It places the star up and down the diagram.",
    color: "It places the star across the diagram.",
    note: "It lies beyond the nearby-stars catalogs, or is too bright for Gaia. Its place on the diagram is an estimate of what Gaia would have measured, and the bars through its mark are one sigma.",
  },
} as const;

/**
 * One of the sky's brightest stars, drawn from Hipparcos: why it isn't Gaia's, its Hipparcos
 * values as published, and the estimates it's drawn by.
 */
export function brightStarInfo(
  { key, label, star }: { key: string; label: string; star: BrightStar },
  catalogs: CatalogInfo[],
  on: keyof typeof DRAWN,
): StarInfo {
  const drawn = DRAWN[on];
  const { object, photometry: ph } = star;
  const estimate = ph.gaia_estimate;
  const gSource = estimate?.g_mag.from === "v" ? FROM_V_SOURCE : ESTIMATE_SOURCE;
  const distance = star.distance_from_sun;
  const share = distance?.uncertainty ? distance.uncertainty.value / distance.value : null;

  const distanceNote = brightDistanceSource(star, catalogs);
  const absolute = `Derived by the API: the estimated G less the distance modulus at its distance from the Sun, with no extinction correction. ${drawn.absolute}`;
  const color = `${ESTIMATE_SOURCE} From V − I; its uncertainty is the relation's scatter. ${drawn.color}`;

  const notes: CardNote[] = [
    {
      tone: "warn",
      title: "Drawn from Hipparcos, not Gaia",
      text: drawn.note,
    },
  ];
  if (share !== null && share > 0.1) {
    notes.push({
      tone: "warn",
      title: "Uncertain distance",
      text: `Its distance is uncertain by ${percent(share)}, so it could lie that much nearer or farther.`,
    });
  }
  if (distance && placedOtherwise(star)) {
    notes.push({
      tone: "info",
      title: "Not placed by Hipparcos's parallax",
      text: `Placed by ${distanceSource(distance.inputs[0], catalogs)}, the distance its own page gives.`,
    });
  }
  notes.push({
    tone: "info",
    title: "Not corrected for dust",
    text: "Dust dims and reddens the farther of the brightest stars.",
  });

  return {
    key,
    title: label,
    kind: object ? kindOf(object.object_type) : "Star",
    designation: object ? `HIP ${star.hip}` : null,
    listed: null,
    distance: distanceFromSun(distance, distanceNote),
    status: null,
    color: starColor(estimate?.bp_rp?.value ?? null),
    objectId: object?.id ?? null,
    measurable: false,
    planets: 0,
    keyValues: [
      ...derived("G (est.)", estimate?.g_mag, gSource),
      ...derived("Abs. G (est.)", estimate?.absolute_g_mag, absolute),
      ...derived("BP − RP (est.)", estimate?.bp_rp, color).map((v) => ({ ...v, swatch: true })),
    ],
    values: [
      { label: "Distance", value: <DerivedValue q={distance} />, source: distanceNote },
      {
        label: "Hipparcos parallax",
        value: <QuantityValue q={star.parallax} />,
        source: "Hipparcos's (the 2007 new reduction), as published.",
      },
      {
        label: "Hp",
        value: <QuantityValue q={ph.hp_mag} />,
        source: "Hipparcos's own magnitude, as published.",
      },
      {
        label: "B − V",
        value: <QuantityValue q={ph.b_v} />,
        source: "Hipparcos's, as published.",
      },
      {
        label: "V − I",
        value: <QuantityValue q={ph.v_i} />,
        source: "Hipparcos's, as published.",
      },
      ...(ph.v_mag
        ? [
            {
              label: "V",
              value: <QuantityValue q={ph.v_mag} />,
              source: `SIMBAD's, as published${ph.v_mag.reference?.bibcode ? ` (${ph.v_mag.reference.bibcode})` : ""}, for a star Hipparcos's own magnitude is too faint for.`,
            },
          ]
        : []),
      {
        label: "G, estimated",
        value: <DerivedValue q={estimate?.g_mag} />,
        source: gSource,
      },
      {
        label: "Absolute G, estimated",
        value: <DerivedValue q={estimate?.absolute_g_mag} />,
        source: absolute,
      },
      {
        label: "BP − RP, estimated",
        value: <DerivedValue q={estimate?.bp_rp} />,
        source: color,
      },
      ...positionValues(star.position, "Hipparcos's, at its epoch, with no proper motion applied."),
      catalogValue(star.source, catalogs),
    ],
    notes,
  };
}
