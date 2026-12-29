// What's picked on the chart, as sections of its card: a planet, one of the Sun's, a searched
// system's planets and a selected box.
import { Link } from "@tanstack/react-router";
import type { DerivedValue, Measurement, Uncertainty } from "api/rpc";
import { cn } from "cn";
import { DownloadIcon, FileTextIcon, LoaderCircleIcon, OrbitIcon } from "lucide-react";
import { roundToSignificant } from "@arcosmos/astronomy";
import { lightYearsText } from "#/components/apps/format";
import { counted } from "#/components/apps/head-text";
import { CompactUncertainty, ReferenceLink } from "#/components/apps/parts";
import { PLACE_LABELS } from "#/components/apps/system/zone";
import {
  AllValues,
  BesideIcon,
  PickSection,
  Tile,
  Tiles,
  type FullValue,
} from "#/components/apps/viewport/card";
import { Facts, FINE_PRINT, GroupLabel, type Fact } from "#/components/ui/facts";
import { PLAIN_BUTTON, ROW_BUTTON, LINK } from "#/components/ui/looks";
import { saveFile } from "#/lib/csv";
import { idPath } from "#/lib/object-paths";
import { objectLink } from "#/lib/object-routes";
import {
  distancesDiffer,
  isConservative,
  isOptimistic,
  MODEL_COOLEST,
  MODEL_HOTTEST,
  PLACES,
  SIZE_CLASSES,
  SIZE_LABELS,
  starlightDiffers,
  starlightFromOrbit,
  type Box,
  type Census,
  type Counts,
  type Plotted,
} from "./chart";
import { selectionCsv } from "./export";
import type { Column, Planets } from "./planets";
import type { SolarPlanet } from "./solar";
import type { PapersState } from "./usePapers";

const ARCHIVE = "nasa-exoplanet-archive";

/** One of the stream's values as the API would give it, so it prints as published. */
function published(column: Column, row: number) {
  const plus = column.plus[row];
  const minus = column.minus[row];
  const uncertainty: Uncertainty | null =
    Number.isFinite(plus) || Number.isFinite(minus)
      ? {
          kind: "asymmetric",
          plus: Number.isFinite(plus) ? plus : null,
          minus: Number.isFinite(minus) ? minus : null,
        }
      : null;
  return { value: column.value[row], uncertainty };
}

/** A derived number to three significant digits, after "≈", as the apps print a model's numbers. */
const about = (value: number) => `≈ ${roundToSignificant(value)}`;

/** Where a planet's starlight puts it against its star's zone, by both models. */
function Zone({ place, clamped }: { place: (typeof PLACES)[number]; clamped: boolean }) {
  return (
    <div className="flex flex-col gap-2">
      <Facts
        columns={2}
        facts={[
          { label: "Conservative zone", value: isConservative(place) ? "Inside" : "Outside" },
          { label: "Optimistic zone", value: isOptimistic(place) ? "Inside" : "Outside" },
        ]}
      />
      {clamped && (
        <p className={FINE_PRINT}>
          Its star lies outside the {MODEL_COOLEST.toLocaleString("en-US")} to{" "}
          {MODEL_HOTTEST.toLocaleString("en-US")} K the model covers, so its place is by the nearest
          end's zone, an extrapolation.
        </p>
      )}
    </div>
  );
}

/** The archive's measurement of a quantity in a record, its paper's link beside the value. */
function archiveValue(measurements: Measurement[] | undefined, quantity: string) {
  return measurements?.find((m) => m.quantity === quantity && m.source.catalog === ARCHIVE);
}

/** The star's distance as the API derives it, as a measurement would give it; null where there's none. */
function derivedDistance({ hostDistance: d }: Planets, row: number) {
  if (!Number.isFinite(d.value[row])) return null;
  const sigma = d.uncertainty[row];
  const uncertainty: Uncertainty | null = Number.isFinite(sigma)
    ? { kind: "symmetric", value: sigma }
    : null;
  return { value: d.value[row], unit: "pc", uncertainty };
}

/** A catalog's name, by its id. */
function catalogName({ catalogs }: Planets, id: string | null) {
  return catalogs.find((c) => c.id === id)?.name ?? id ?? "";
}

/** The derived distance in the star's own record, where that comes from another catalog than the chart's. */
function pageDistance(papers: PapersState | null, catalog: string | null): DerivedValue | null {
  const host = papers?.status === "done" ? papers.answer.host : null;
  if (!host || !("data" in host)) return null;
  const distance = host.data.derived.find((d) => d.quantity === "distance");
  return distance && distance.inputs[0]?.source.catalog !== catalog ? distance : null;
}

/**
 * Where the picked planet's distance isn't the whole story: the archive's, when it differs from
 * the derived one, and the star's own page's, when Gaia DR4 gives it one there.
 */
function OtherDistances({
  planets,
  row,
  papers,
}: {
  planets: Planets;
  row: number;
  papers: PapersState | null;
}) {
  const archive = planets.values.distance;
  const onPage = pageDistance(papers, planets.hostDistance.catalog[row]);
  return (
    <>
      {distancesDiffer(archive.value[row], planets.hostDistance.value[row]) && (
        <p className={FINE_PRINT}>
          The archive gives this system's distance as{" "}
          {lightYearsText({ ...published(archive, row), unit: "pc" })} light-years. The chart goes
          by the star's own, from {catalogName(planets, planets.hostDistance.catalog[row])}.
        </p>
      )}
      {onPage && (
        <p className={FINE_PRINT}>
          The star's own page gives {lightYearsText(onPage)} light-years, by a parallax from{" "}
          {onPage.inputs[0].source.catalog === "gaia-dr4"
            ? "Gaia DR4"
            : onPage.inputs[0].source.catalog}
          , which the chart's list of planets doesn't read.
        </p>
      )}
    </>
  );
}

/**
 * The papers behind the picked planet's values, once its records arrive: its starlight's,
 * its radius's, and its star's temperature's where the star's record gives the same value
 * this planet's row does (the archive keeps a star's values per planet).
 */
function Papers({ papers, temperature }: { papers: PapersState | null; temperature: number }) {
  if (!papers || papers.status === "pending") {
    return (
      <p className={cn(FINE_PRINT, "flex items-center gap-1.5")}>
        <LoaderCircleIcon className="size-3.5 animate-spin" />
        Finding the papers
      </p>
    );
  }
  if (papers.status === "error") {
    return <p className={FINE_PRINT}>{papers.message}</p>;
  }
  const planet = "data" in papers.answer.planet ? papers.answer.planet.data.measurements : [];
  const host =
    papers.answer.host && "data" in papers.answer.host
      ? papers.answer.host.data.measurements
      : undefined;
  const starTemperature = archiveValue(host, "effective_temperature");
  // The archive keeps a star's values per planet, and the star's own record is its first
  // planet's row: where that gives another temperature, its paper isn't this one's.
  const otherTemperature =
    starTemperature && starTemperature.value !== temperature ? starTemperature : null;
  const rows: [string, Measurement | undefined][] = [
    ["Starlight", archiveValue(planet, "insolation_flux")],
    ["Radius", archiveValue(planet, "radius")],
    ["Star's temp.", otherTemperature ? undefined : starTemperature],
  ];
  const values: FullValue[] = rows.map(([label, m]) => ({
    label,
    value: m ? <ReferenceLink reference={m.reference} /> : "—",
  }));
  return (
    <>
      <AllValues values={values} />
      {otherTemperature && (
        <p className={FINE_PRINT}>
          This planet's row of the archive gives its star {temperature} K; the star's own record,
          from another planet's row, gives {String(otherTemperature.value)} K (
          <ReferenceLink reference={otherTemperature.reference} />
          ).
        </p>
      )}
    </>
  );
}

/**
 * The picked planet: where it sits and why. Its two numbers as the archive publishes them,
 * with their errors and papers; its place against its star's zone by both models; and where
 * the starlight its star's luminosity and its orbit give differs from the archive's.
 */
export function PlanetPick({
  plotted,
  index,
  papers,
  onClear,
}: {
  plotted: Plotted;
  index: number;
  papers: PapersState | null;
  onClear: () => void;
}) {
  const { planets } = plotted;
  const row = plotted.rows[index];
  const v = planets.values;
  const id = planets.id[row];
  const hostId = planets.hostId[row];
  const hostName = planets.hostName[row];
  const place = PLACES[plotted.place[index]];
  const radiusCalculated = plotted.radiusCalculated[index] === 1;
  const fromOrbit = starlightFromOrbit(
    v.host_log_luminosity.value[row],
    v.semi_major_axis.value[row],
  );
  const differs = starlightDiffers(v.insolation_flux.value[row], fromOrbit);
  const distance = derivedDistance(planets, row);
  const lightYears = distance && lightYearsText(distance).split(" ± ");
  const distanceFrom = catalogName(planets, planets.hostDistance.catalog[row]);

  const facts: Fact[] = [
    {
      label: "Starlight",
      value: `${v.insolation_flux.value[row]} S⊕`,
      extra: (
        <>
          <CompactUncertainty u={published(v.insolation_flux, row).uncertainty} />
          {v.insolation_flux.calculated[row] === 1 && (
            <span className="block">calculated by the archive</span>
          )}
        </>
      ),
      source:
        "The NASA Exoplanet Archive's insolation flux, as published: the starlight the planet receives, with Earth's as 1. Where it says, the archive worked it out from the star and the orbit.",
    },
    {
      label: "Star's temperature",
      value: `${v.host_effective_temperature.value[row]} K`,
      extra: <CompactUncertainty u={published(v.host_effective_temperature, row).uncertainty} />,
      source:
        "The archive's effective temperature for the star, as published in this planet's row.",
    },
    {
      label: "Radius",
      value: Number.isFinite(v.radius.value[row]) ? `${v.radius.value[row]} R⊕` : "—",
      extra: (
        <>
          <CompactUncertainty u={published(v.radius, row).uncertainty} />
          <span className="block">
            {radiusCalculated
              ? "calculated from the mass"
              : SIZE_LABELS[SIZE_CLASSES[plotted.size[index]]]}
          </span>
        </>
      ),
      source:
        "The archive's radius, as published. A radius the archive calculated from the mass estimates what a planet of that mass might be, and isn't a measurement.",
    },
    {
      label: "Distance",
      value: lightYears ? `${lightYears[0]} ly` : "—",
      extra: lightYears?.[1] && `± ${lightYears[1]}`,
      source: distance
        ? planets.hostDistance.method[row] === "parallax"
          ? `The star's distance as the Arcosmos API derives it, from the parallax in ${distanceFrom}, rounded to its uncertainty.`
          : `No catalog has a good enough parallax for the star, so this is the distance ${distanceFrom} publishes, rounded to its uncertainty.`
        : "No catalog gives the star a distance.",
    },
  ];

  return (
    <PickSection
      label="Picked planet"
      onClear={onClear}
      title={planets.name[row]}
      kind={
        <>
          {PLACE_LABELS[place]}
          {hostName && (
            <>
              . It orbits{" "}
              {hostId ? (
                <Link {...objectLink(idPath({ id: hostId, object_type: "star" }))} className={LINK}>
                  {hostName}
                </Link>
              ) : (
                hostName
              )}
            </>
          )}
        </>
      }
    >
      {id && (
        <Tiles label="What to do with this planet">
          <Tile kind="main" asChild>
            <Link to="/apps/system" search={{ q: id }}>
              <OrbitIcon />
              Its system
            </Link>
          </Tile>
          {!radiusCalculated && Number.isFinite(v.radius.value[row]) && (
            <Tile asChild>
              <Link to="/apps/sizes" search={{ a: "Earth", b: id }}>
                <BesideIcon />
                Beside Earth
              </Link>
            </Tile>
          )}
          <Tile asChild>
            <Link {...objectLink(idPath({ id, object_type: "planet" }))}>
              <FileTextIcon />
              Full page
            </Link>
          </Tile>
        </Tiles>
      )}

      <Facts facts={facts} columns={2} />
      <OtherDistances planets={planets} row={row} papers={papers} />
      <Zone place={place} clamped={plotted.clamped[index] === 1} />

      {differs && (
        <p className={FINE_PRINT}>
          Its star's luminosity and its orbit give {about(fromOrbit)} S⊕ (L / a²), more than 20%
          from the archive's starlight: the archive's values come from different papers. The chart
          places it by the archive's.
        </p>
      )}

      <div className="flex flex-col gap-2">
        <GroupLabel>Papers</GroupLabel>
        {id ? (
          <Papers papers={papers} temperature={v.host_effective_temperature.value[row]} />
        ) : (
          <p className={FINE_PRINT}>
            The API has no object for this planet, so its papers can't be looked up.
          </p>
        )}
      </div>
    </PickSection>
  );
}

/** One of the Sun's planets, marked for comparison. */
export function SolarPick({ planet, onClear }: { planet: SolarPlanet; onClear: () => void }) {
  return (
    <PickSection
      label="Picked planet"
      onClear={onClear}
      title={planet.label}
      kind={`${PLACE_LABELS[planet.place]}. One of the Sun's planets`}
    >
      <Tiles label="What to do with this planet">
        <Tile asChild>
          <Link {...objectLink(idPath({ id: planet.id, object_type: "planet" }))}>
            <FileTextIcon />
            Full page
          </Link>
        </Tile>
      </Tiles>
      <Facts
        columns={2}
        facts={[
          {
            label: "Starlight",
            value: `${about(planet.starlight)} S⊕`,
            source:
              "Worked out by this page as L / a², from the Sun's nominal luminosity (IAU 2015 Resolution B3) and the planet's semi-major axis at J2000 (JPL), so Earth's is about 1.",
          },
          {
            label: "Sun's temperature",
            value: `${planet.temperature} K`,
            source: "The Sun's nominal effective temperature, IAU 2015 Resolution B3.",
          },
        ]}
      />
      <Zone place={planet.place} clamped={false} />
    </PickSection>
  );
}

/** A searched star's planets: each on the chart, by its zone, to pick. */
export function SystemPick({
  name,
  plotted,
  members,
  missing,
  picked,
  onPick,
  onClear,
}: {
  name: string;
  plotted: Plotted;
  /** Its plotted planets. */
  members: number[];
  /** Its planets the chart can't place. */
  missing: string[];
  /** The one of them picked, by its place among the plotted. */
  picked: number | null;
  onPick: (index: number) => void;
  onClear: () => void;
}) {
  const { planets } = plotted;
  return (
    <PickSection
      label="Searched system"
      clearLabel="Clear the search"
      onClear={onClear}
      title={name}
      kind={`${counted(members.length, "planet")} on the chart`}
    >
      {members.length > 0 && (
        <ul className="-mx-2 flex flex-col">
          {members.map((i) => {
            const place = PLACES[plotted.place[i]];
            return (
              <li key={i}>
                <button
                  type="button"
                  aria-pressed={i === picked}
                  onClick={() => onPick(i)}
                  className={ROW_BUTTON}
                >
                  <span className="min-w-0 font-semibold wrap-anywhere">
                    {planets.name[plotted.rows[i]]}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {isConservative(place)
                      ? "Conservative zone"
                      : isOptimistic(place)
                        ? "Optimistic zone"
                        : place === "interior"
                          ? "Too much starlight"
                          : "Too little starlight"}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {missing.length > 0 && (
        <p className={FINE_PRINT}>
          Not on the chart, with no published starlight or star temperature: {missing.join(", ")}.
        </p>
      )}
    </PickSection>
  );
}

function CountRows({ counts }: { counts: Counts }) {
  return (
    <table className="w-full text-xs tabular-nums">
      <thead className="text-muted-foreground">
        <tr>
          <th className="py-1 text-left font-normal">Size</th>
          <th className="py-1 pl-2 text-right font-normal">All</th>
          <th className="py-1 pl-2 text-right font-normal">Optimistic</th>
          <th className="py-1 pl-2 text-right font-normal">Conservative</th>
        </tr>
      </thead>
      <tbody className="font-semibold">
        {SIZE_CLASSES.map((size) => {
          const c = counts.bySize[size];
          return (
            <tr key={size}>
              <td className="py-1 font-normal">{SIZE_LABELS[size]}</td>
              <td className="py-1 text-right">{c.total}</td>
              <td className="py-1 text-right">{c.optimistic}</td>
              <td className="py-1 text-right">{c.conservative}</td>
            </tr>
          );
        })}
        <tr className="border-t">
          <td className="py-1 font-normal">Every size</td>
          <td className="py-1 text-right">{counts.total}</td>
          <td className="py-1 text-right">{counts.optimistic}</td>
          <td className="py-1 text-right">{counts.conservative}</td>
        </tr>
      </tbody>
    </table>
  );
}

/** The selection: how many planets it holds, by zone and size, and its CSV. */
export function SelectionPick({
  plotted,
  mask,
  selection,
  census,
  onClear,
}: {
  plotted: Plotted;
  mask: Uint8Array;
  selection: Box;
  census: Census;
  onClear: () => void;
}) {
  const selected = census.selected;
  if (!selected) return null;
  const s = (x: number) => roundToSignificant(10 ** x);
  return (
    <PickSection
      label="Selection"
      // The same selection, while a filter changes how many planets it holds.
      pickKey={`box:${selection.xLo},${selection.xHi},${selection.yLo},${selection.yHi}`}
      clearLabel="Clear the selection"
      onClear={onClear}
      title={counted(selected.total, "planet")}
      kind={`${s(selection.xLo)} to ${s(selection.xHi)} S⊕, stars of ${Math.round(selection.yLo)} to ${Math.round(selection.yHi)} K`}
    >
      <CountRows counts={selected} />
      <button
        type="button"
        className={PLAIN_BUTTON}
        disabled={selected.total === 0}
        title="The selected planets as a CSV file: the archive's starlight, star temperature, radius and distance as published, its star's derived distance, and each planet's place against its star's zone"
        onClick={() =>
          saveFile(selectionCsv(plotted, mask, selection), "habitable-zone-selection.csv")
        }
      >
        <DownloadIcon />
        Download as CSV
      </button>
    </PickSection>
  );
}
