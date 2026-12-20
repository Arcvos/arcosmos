// A row of the nearby-stars table, for the tests of what reads them.
import type { NearbyStar } from "./types";

/** A nearby star with only what a test sets; the rest empty. */
export function star(fields: {
  cns5?: number;
  name?: string;
  gj?: string | null;
  component?: string | null;
  ra?: number;
  dec?: number;
  distance?: number;
  fromSun: number;
  parallax?: [number, number | null] | null;
  bpRp?: number | null;
  absoluteG?: number | null;
  g?: number | null;
  /** CNS5's G, G - RP and absolute G from Hipparcos. */
  hip?: { g: number; gRp: number; absoluteG: number };
  planets?: number;
}): NearbyStar {
  const mag = (value: number | null | undefined) =>
    value === null || value === undefined
      ? null
      : { value, unit: "mag" as const, uncertainty: null };
  return {
    object: fields.name
      ? {
          id: `id-${fields.name}`,
          canonical_name: fields.name,
          object_type: "star",
          matched_by: "catalog_record",
        }
      : null,
    designations: {
      cns5: fields.cns5 ?? null,
      gj: fields.gj ?? null,
      component: fields.component ?? null,
      hip: null,
      gaia_dr3: null,
    },
    position:
      fields.ra === undefined
        ? null
        : { ra: fields.ra, dec: fields.dec!, unit: "deg", frame: "ICRS", epoch: 2016 },
    parallax:
      fields.parallax === null || fields.parallax === undefined
        ? null
        : {
            value: fields.parallax[0],
            unit: "mas",
            uncertainty:
              fields.parallax[1] === null ? null : { kind: "symmetric", value: fields.parallax[1] },
          },
    distance: { value: fields.distance ?? 0, unit: "pc", uncertainty: null },
    distance_from_sun: { value: fields.fromSun, unit: "pc", uncertainty: null },
    planet_count: fields.planets ?? 0,
    photometry: {
      g_mag: mag(fields.g === undefined ? 10 : fields.g),
      bp_mag: null,
      rp_mag: null,
      bp_rp: mag(fields.bpRp),
      absolute_g_mag:
        fields.absoluteG === null || fields.absoluteG === undefined
          ? null
          : {
              value: fields.absoluteG,
              unit: "mag",
              uncertainty: null,
              parallax_uncertainty: null,
            },
      g_mag_from_hip: mag(fields.hip?.g),
      g_rp_from_hip: mag(fields.hip?.gRp),
      absolute_g_mag_from_hip: fields.hip
        ? {
            value: fields.hip.absoluteG,
            unit: "mag",
            uncertainty: null,
            parallax_uncertainty: null,
          }
        : null,
    },
    source: { catalog: "cns5", release: "2023", record: String(fields.cns5 ?? 0) },
  };
}
