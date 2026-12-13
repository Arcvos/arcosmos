import { Link } from "@tanstack/react-router";
import type { Measurement, Uncertainty } from "api/rpc";
import { ArrowRightIcon, DownloadIcon, LoaderCircleIcon, XIcon } from "lucide-react";
import { roundToSignificant } from "@arcosmos/astronomy";
import { formatPublished, lightYearsText } from "#/components/apps/format";
import { ReferenceLink } from "#/components/apps/parts";
import { PLACE_LABELS } from "#/components/apps/system/zone";
import { Eyebrow, Facts, OverlayCard, type Fact } from "#/components/apps/viewport/overlay";
import { Button } from "#/components/ui/button";
import { idPath } from "#/lib/object-paths";
import { objectLink } from "#/lib/object-routes";
import {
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
import { saveFile, selectionCsv } from "./export";
import type { Column } from "./planets";
import type { SolarPlanet } from "./solar";
import type { PapersState } from "./usePapers";

const ARCHIVE = "nasa-exoplanet-archive";

function ClearButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button variant="ghost" size="icon-xs" aria-label={label} onClick={onClick}>
      <XIcon />
    </Button>
  );
}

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

/** A value from the stream with its errors, as published, or a dash. */
function valueText(column: Column, row: number) {
  return Number.isFinite(column.value[row]) ? formatPublished(published(column, row)) : "—";
}

/** A derived number to three significant digits, after "≈", as the apps print a model's numbers. */
const about = (value: number) => `≈ ${roundToSignificant(value)}`;

function Zone({ place, clamped }: { place: (typeof PLACES)[number]; clamped: boolean }) {
  return (
    <div className="flex flex-col gap-1 text-xs">
      <p className="font-medium">{PLACE_LABELS[place]}</p>
      <p className="text-muted-foreground">
        Conservative zone: {isConservative(place) ? "inside" : "outside"} · Optimistic zone:{" "}
        {isOptimistic(place) ? "inside" : "outside"}
      </p>
      {clamped && (
        <p className="text-muted-foreground">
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

/**
 * The papers behind the picked planet's values, once its records arrive: its starlight's,
 * its radius's, and its star's temperature's where the star's record gives the same value
 * this planet's row does (the archive keeps a star's values per planet).
 */
function Papers({ papers, temperature }: { papers: PapersState | null; temperature: number }) {
  if (!papers || papers.status === "pending") {
    return (
      <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <LoaderCircleIcon className="size-3 animate-spin" />
        Finding the papers…
      </p>
    );
  }
  if (papers.status === "error") {
    return <p className="text-[11px] text-muted-foreground">{papers.message}</p>;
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
    ["Star's temperature", otherTemperature ? undefined : starTemperature],
  ];
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-[11px]">
      {rows.map(([label, m]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="min-w-0 wrap-anywhere">
            {m ? (
              <ReferenceLink reference={m.reference} />
            ) : (
              <span className="text-muted-foreground/60">—</span>
            )}
          </dd>
        </div>
      ))}
      {otherTemperature && (
        <dd className="col-span-2 text-muted-foreground">
          This planet's row of the archive gives its star {temperature} K; the star's own record,
          from another planet's row, gives {String(otherTemperature.value)} K (
          <ReferenceLink reference={otherTemperature.reference} />
          ).
        </dd>
      )}
    </dl>
  );
}

/**
 * The picked planet: where it sits and why. Its two numbers as the archive publishes them,
 * with their errors and papers; its place against its star's zone by both models; and where
 * the starlight its star's luminosity and its orbit give differs from the archive's.
 */
export function PlanetCard({
  plotted,
  index,
  papers,
  onClose,
}: {
  plotted: Plotted;
  index: number;
  papers: PapersState | null;
  onClose: () => void;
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
  const distance = v.distance.value[row];

  const facts: Fact[] = [
    {
      label: "Starlight",
      value: `${valueText(v.insolation_flux, row)} S⊕`,
      extra: v.insolation_flux.calculated[row] ? "calculated by the archive" : undefined,
      source:
        "The NASA Exoplanet Archive's insolation flux, as published: the starlight the planet receives, with Earth's as 1. Where it says, the archive worked it out from the star and the orbit.",
    },
    {
      label: "Star's temperature",
      value: `${valueText(v.host_effective_temperature, row)} K`,
      source:
        "The archive's effective temperature for the star, as published in this planet's row.",
    },
    {
      label: "Radius",
      value: Number.isFinite(v.radius.value[row]) ? `${valueText(v.radius, row)} R⊕` : "—",
      extra: radiusCalculated
        ? "calculated from the mass"
        : SIZE_LABELS[SIZE_CLASSES[plotted.size[index]]],
      source:
        "The archive's radius, as published. A radius the archive calculated from the mass estimates what a planet of that mass might be, and isn't a measurement.",
    },
    {
      label: "Distance",
      value: Number.isFinite(distance)
        ? `${lightYearsText({ ...published(v.distance, row), unit: "pc" })} ly`
        : "—",
      source: "The archive's distance to the system, in light-years, rounded to its uncertainty.",
    },
  ];

  return (
    <OverlayCard>
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <Eyebrow>Picked planet</Eyebrow>
          <p className="font-medium">{planets.name[row]}</p>
          {hostName && (
            <p className="text-xs text-muted-foreground">
              orbits{" "}
              {hostId ? (
                <Link
                  {...objectLink(idPath({ id: hostId, object_type: "star" }))}
                  className="text-foreground underline-offset-3 hover:text-nebula-soft hover:underline"
                >
                  {hostName}
                </Link>
              ) : (
                hostName
              )}
            </p>
          )}
        </div>
        <ClearButton label="Clear the pick" onClick={onClose} />
      </div>

      <Facts facts={facts} columns={2} />
      <Zone place={place} clamped={plotted.clamped[index] === 1} />

      {differs && (
        <p className="text-xs text-muted-foreground">
          Its star's luminosity and its orbit give {about(fromOrbit)} S⊕ (L / a²), more than 20%
          from the archive's starlight: the archive's values come from different papers. The chart
          places it by the archive's.
        </p>
      )}

      <div className="flex flex-col gap-1">
        <Eyebrow>Papers</Eyebrow>
        {id ? (
          <Papers papers={papers} temperature={v.host_effective_temperature.value[row]} />
        ) : (
          <p className="text-[11px] text-muted-foreground">
            The API has no object for this planet, so its papers can't be looked up.
          </p>
        )}
      </div>

      {id && (
        <div className="flex flex-wrap gap-1.5">
          <Button asChild variant="outline" size="xs">
            <Link to="/apps/system" search={{ q: id }}>
              Its system
              <ArrowRightIcon data-icon="inline-end" />
            </Link>
          </Button>
          <Button asChild variant="ghost" size="xs" className="text-nebula-soft">
            <Link {...objectLink(idPath({ id, object_type: "planet" }))}>Look it up</Link>
          </Button>
          {!radiusCalculated && Number.isFinite(v.radius.value[row]) && (
            <Button asChild variant="ghost" size="xs" className="text-nebula-soft">
              <Link to="/apps/sizes" search={{ a: "Earth", b: id }}>
                Beside Earth
              </Link>
            </Button>
          )}
        </div>
      )}
    </OverlayCard>
  );
}

/** One of the Sun's planets, marked for comparison. */
export function SolarCard({ planet, onClose }: { planet: SolarPlanet; onClose: () => void }) {
  return (
    <OverlayCard>
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <Eyebrow>The Sun's planets</Eyebrow>
          <p className="font-medium">{planet.label}</p>
        </div>
        <ClearButton label="Clear the pick" onClick={onClose} />
      </div>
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
      <Button asChild variant="ghost" size="xs" className="self-start text-nebula-soft">
        <Link {...objectLink(idPath({ id: planet.id, object_type: "planet" }))}>Look it up</Link>
      </Button>
    </OverlayCard>
  );
}

/** A searched star's planets: each on the chart, by its zone, to pick. */
export function SystemCard({
  name,
  plotted,
  members,
  missing,
  onPick,
  onClose,
}: {
  name: string;
  plotted: Plotted;
  /** Its plotted planets. */
  members: number[];
  /** Its planets the chart can't place. */
  missing: string[];
  onPick: (index: number) => void;
  onClose: () => void;
}) {
  const { planets } = plotted;
  return (
    <OverlayCard>
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <Eyebrow>Searched system</Eyebrow>
          <p className="font-medium">{name}</p>
        </div>
        <ClearButton label="Clear the search" onClick={onClose} />
      </div>
      {members.length > 0 && (
        <ul className="flex flex-col gap-1 text-xs">
          {members.map((i) => {
            const place = PLACES[plotted.place[i]];
            return (
              <li key={i} className="flex items-baseline justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onPick(i)}
                  className="truncate text-left font-medium underline-offset-3 hover:text-nebula-soft hover:underline"
                >
                  {planets.name[plotted.rows[i]]}
                </button>
                <span className="shrink-0 text-muted-foreground">
                  {isConservative(place)
                    ? "conservative zone"
                    : isOptimistic(place)
                      ? "optimistic zone"
                      : place === "interior"
                        ? "too much starlight"
                        : "too little starlight"}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {missing.length > 0 && (
        <p className="text-[11px] text-muted-foreground">
          Not on the chart, with no published starlight or star temperature: {missing.join(", ")}.
        </p>
      )}
    </OverlayCard>
  );
}

function CountRows({ counts }: { counts: Counts }) {
  return (
    <table className="w-full text-[11px] tabular-nums">
      <thead className="text-muted-foreground">
        <tr>
          <th className="py-0.5 text-left font-normal">Size</th>
          <th className="py-0.5 text-right font-normal">All</th>
          <th className="py-0.5 text-right font-normal">Optimistic</th>
          <th className="py-0.5 text-right font-normal">Conservative</th>
        </tr>
      </thead>
      <tbody className="font-mono">
        {SIZE_CLASSES.map((size) => {
          const c = counts.bySize[size];
          return (
            <tr key={size}>
              <td className="py-0.5 font-sans">{SIZE_LABELS[size]}</td>
              <td className="py-0.5 text-right">{c.total}</td>
              <td className="py-0.5 text-right">{c.optimistic}</td>
              <td className="py-0.5 text-right">{c.conservative}</td>
            </tr>
          );
        })}
        <tr className="border-t border-border/60">
          <td className="py-0.5 font-sans">Every size</td>
          <td className="py-0.5 text-right">{counts.total}</td>
          <td className="py-0.5 text-right">{counts.optimistic}</td>
          <td className="py-0.5 text-right">{counts.conservative}</td>
        </tr>
      </tbody>
    </table>
  );
}

/** The selection: how many planets it holds, by zone and size, and its CSV. */
export function SelectionCard({
  plotted,
  mask,
  selection,
  census,
  onClose,
}: {
  plotted: Plotted;
  mask: Uint8Array;
  selection: Box;
  census: Census;
  onClose: () => void;
}) {
  const selected = census.selected;
  if (!selected) return null;
  const s = (x: number) => roundToSignificant(10 ** x);
  return (
    <OverlayCard>
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <Eyebrow>Selection</Eyebrow>
          <p className="font-medium">
            {selected.total.toLocaleString("en-US")} {selected.total === 1 ? "planet" : "planets"}
          </p>
          <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
            {s(selection.xLo)} to {s(selection.xHi)} S⊕ · {Math.round(selection.yLo)} to{" "}
            {Math.round(selection.yHi)} K
          </p>
        </div>
        <ClearButton label="Clear the selection" onClick={onClose} />
      </div>
      <CountRows counts={selected} />
      <Button
        variant="ghost"
        size="xs"
        className="self-start text-nebula-soft"
        disabled={selected.total === 0}
        title="The selected planets as a CSV file: the archive's starlight, star temperature, radius and distance as published, with each planet's place against its star's zone"
        onClick={() =>
          saveFile(
            selectionCsv(plotted, mask, selection),
            "habitable-zone-selection.csv",
            "text/csv;charset=utf-8",
          )
        }
      >
        <DownloadIcon data-icon="inline-start" />
        Download as CSV
      </Button>
    </OverlayCard>
  );
}
