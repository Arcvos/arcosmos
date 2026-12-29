// The selected planets as a CSV file, for a lab report or a spreadsheet: the archive's
// values as the chart holds them, which are its doubles as published, where the chart
// places each against its star's zone (Kopparapu et al. 2014), and its star's derived distance.
import { textCell } from "#/lib/csv";
import {
  inBox,
  isConservative,
  isOptimistic,
  PLACES,
  SIZE_CLASSES,
  type Box,
  type Plotted,
} from "./chart";

/** A number as published: the double's own shortest form, empty where there's none. */
function number(value: number) {
  return Number.isFinite(value) ? String(value) : "";
}

export const CSV_COLUMNS = [
  "planet",
  "host",
  "planet_id",
  "host_id",
  "insolation_flux_s_earth",
  "insolation_flux_error_plus",
  "insolation_flux_error_minus",
  "insolation_flux_calculated",
  "host_effective_temperature_k",
  "host_effective_temperature_error_plus",
  "host_effective_temperature_error_minus",
  "radius_r_earth",
  "radius_calculated",
  "size_class",
  "zone_place",
  "in_conservative_zone",
  "in_optimistic_zone",
  "host_outside_model_range",
  "distance_pc",
  "discovery_method",
  "discovery_year",
  "host_distance_pc",
  "host_distance_uncertainty_pc",
  "host_distance_method",
  "host_distance_catalog",
];

/**
 * The shown planets inside a box as CSV (RFC 4180), one row each, in the archive's name
 * order. `size_class` is by the radius's value; `radius_calculated` says where the archive
 * calculated it from the mass. `zone_place` is @arcosmos/astronomy's word for where the
 * planet's starlight puts it, at the nearest end's zone where `host_outside_model_range`.
 * `distance_pc` is the archive's; the `host_distance` columns are the API's derived distance,
 * which the chart filters by, as computed.
 */
export function selectionCsv(p: Plotted, mask: Uint8Array, box: Box | null) {
  const { planets } = p;
  const { hostDistance } = planets;
  const { insolation_flux: s, host_effective_temperature: t, radius, distance } = planets.values;
  const lines = [CSV_COLUMNS.join(",")];
  for (let i = 0; i < p.count; i++) {
    if (!mask[i] || (box && !inBox(box, p.x[i], p.y[i]))) continue;
    const row = p.rows[i];
    const place = PLACES[p.place[i]];
    const bool = (b: boolean | number) => (b ? "true" : "false");
    lines.push(
      [
        textCell(planets.name[row]),
        textCell(planets.hostName[row] ?? ""),
        planets.id[row] ?? "",
        planets.hostId[row] ?? "",
        number(s.value[row]),
        number(s.plus[row]),
        number(s.minus[row]),
        bool(s.calculated[row]),
        number(t.value[row]),
        number(t.plus[row]),
        number(t.minus[row]),
        number(radius.value[row]),
        bool(p.radiusCalculated[i]),
        SIZE_CLASSES[p.size[i]],
        place,
        bool(isConservative(place)),
        bool(isOptimistic(place)),
        bool(p.clamped[i]),
        number(distance.value[row]),
        planets.method[row] ?? "",
        planets.year[row] === null ? "" : String(planets.year[row]),
        number(hostDistance.value[row]),
        number(hostDistance.uncertainty[row]),
        hostDistance.method[row] ?? "",
        hostDistance.catalog[row] ?? "",
      ].join(","),
    );
  }
  return `${lines.join("\r\n")}\r\n`;
}
