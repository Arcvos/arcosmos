// The habitable zone's part of the system viewer: its controls in the inspector, where the
// selected planet sits, and the notes under the diagram. The zone itself is zone.ts's.
import type { CatalogInfo, Measurement } from "api/rpc";
import { KOPPARAPU_2014, type HabitableZone } from "@arcosmos/astronomy";
import { cn } from "cn";
import { catalogShortName, formatMeasurement, roundToSignificant } from "#/components/apps/format";
import { inProse } from "#/components/apps/head-text";
import { Hint, PanelHeading } from "#/components/apps/parts";
import { Eyebrow, Facts, toggle, type Fact } from "#/components/apps/viewport/overlay";
import {
  MAIN_SEQUENCE,
  MAIN_SEQUENCE_SOURCE,
  mainSequenceStar,
  spectralTypeLabel,
} from "./main-sequence";
import type { DiagramPlanet } from "./orbits";
import type { ZoneView } from "./search";
import {
  INSOLATION_TOLERANCE,
  PLACE_LABELS,
  inZone,
  insolationDiffers,
  type PlanetPlace,
  type ZoneStar,
} from "./zone";

const PAPER = {
  label: "Kopparapu et al. 2014",
  url: `https://ui.adsabs.harvard.edu/abs/${KOPPARAPU_2014.bibcode}`,
};
const [LOWEST, HIGHEST] = KOPPARAPU_2014.temperatureRange;

/** A star's name with 's, as prose has it: "the Sun's", "TRAPPIST-1's". */
function possessive(name: string, start = false) {
  return `${inProse(name, start)}'s`;
}

/** A model's number: three significant digits after "≈". */
function approx(value: number) {
  return `≈ ${roundToSignificant(value)}`;
}

/** A zone's edges in words, three significant digits: the conservative zone, then the optimistic. */
function edgesText(zone: HabitableZone) {
  const d = zone.distance;
  const range = (inner: number, outer: number) =>
    `${roundToSignificant(inner)} to ${roundToSignificant(outer)} AU`;
  return {
    conservative: range(d.runawayGreenhouse, d.maximumGreenhouse),
    optimistic: range(d.recentVenus, d.earlyMars),
  };
}

/** What a zone was computed from, in words. */
function starText(star: ZoneStar, hostName: string, catalogs: CatalogInfo[]) {
  if (star.kind === "whatIf") {
    const row = star.from;
    return `a ${spectralTypeLabel(row.type)} star in ${possessive(hostName)} place: ${row.temperature} K and log L = ${row.logLuminosity}, from ${MAIN_SEQUENCE_SOURCE.label.split(",")[0]}'s main sequence`;
  }
  const { luminosity, temperature } = star.from;
  const source = (m: Measurement) => catalogShortName(m.source.catalog, catalogs);
  const same = luminosity.source.catalog === temperature.source.catalog;
  return `${possessive(hostName)} ${luminosity.quantity === "log_luminosity" ? "log luminosity" : "luminosity"}, ${formatMeasurement(luminosity)}${same ? "" : ` (${source(luminosity)})`}, and temperature, ${formatMeasurement(temperature)} (${source(temperature)})`;
}

/** The clamping, when the star is outside the model's range. */
function clampText(zone: HabitableZone, star: ZoneStar, hostName: string) {
  if (!zone.clamped) return null;
  const whose =
    star.kind === "whatIf"
      ? `A ${spectralTypeLabel(star.from.type)} star's`
      : possessive(hostName, true);
  return `${whose} ${Math.round(star.temperature)} K is outside the ${LOWEST} to ${HIGHEST} K the model covers, so the zone drawn is the one for ${zone.temperature} K.`;
}

/**
 * The inspector's habitable-zone controls: the zone on or off, the Sun's planets drawn over
 * the system, and a main-sequence star put in the host's place, with what the zone drawn is.
 */
export function ZoneControls({
  view,
  onView,
  hostName,
  isSun,
  measured,
  star,
  zone,
  reach,
  innermost,
  solar,
  why,
  catalogs,
}: {
  view: ZoneView;
  onView: (view: ZoneView) => void;
  hostName: string;
  /** The Sun's own system: no Sun's planets to draw over it. */
  isSun: boolean;
  /** The host as measured, when it has a luminosity and a temperature. */
  measured: ZoneStar | null;
  /** The star the zone is drawn for: a what-if star, else `measured`. */
  star: ZoneStar | null;
  zone: HabitableZone | null;
  /** How far the drawing reaches, au. */
  reach: number;
  /** The planet whose orbit comes closest to the star, if any is drawn. */
  innermost: DiagramPlanet | null;
  solar: { status: "idle" | "pending" | "done" | "error"; message?: string };
  /** Why no zone can be drawn for the host, when none can. */
  why: string | null;
  catalogs: CatalogInfo[];
}) {
  const shown = view.zone !== false;
  const row = mainSequenceStar(view.star);
  const step = row
    ? MAIN_SEQUENCE.indexOf(row)
    : nearestRow(measured?.temperature ?? MAIN_SEQUENCE_SUN_TEMPERATURE);
  const edges = zone && edgesText(zone);
  const beyond = zone && zone.distance.recentVenus > reach;
  // All of the zone closer in than any orbit: as an M dwarf's would be in the Sun's place.
  const inside =
    zone && innermost && zone.distance.earlyMars < innermost.a * (1 - innermost.e)
      ? ` All of it lies inside ${possessive(innermost.name)} orbit.`
      : "";

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-pressed={shown}
          onClick={() => onView({ ...view, zone: shown ? false : undefined })}
          className={toggle(shown)}
        >
          <span aria-hidden className="size-2 rounded-full bg-habitable/70" />
          Habitable zone
        </button>
        {!isSun && (
          <button
            type="button"
            aria-pressed={view.sun === true}
            onClick={() => onView({ ...view, sun: view.sun ? undefined : true })}
            className={toggle(view.sun === true)}
          >
            <span aria-hidden className="size-2 rounded-full border border-dashed border-cool" />
            The Sun's planets
          </button>
        )}
      </div>

      {view.sun && !isSun && solar.status === "pending" && (
        <p className="text-xs text-muted-foreground">Loading the Sun's planets…</p>
      )}
      {view.sun && !isSun && solar.status === "error" && (
        <p className="text-xs text-destructive">
          The Sun's planets couldn't be loaded: {solar.message}
        </p>
      )}

      {shown && (
        <>
          <label className="flex items-center gap-2.5 text-xs">
            <span className="flex w-16 shrink-0 items-center gap-1 text-muted-foreground">
              Star
              <Hint label="About putting another star here">
                Put a main-sequence star of another type in {possessive(hostName)} place: the zone
                moves with its light, and the planets keep their orbits. Each type's temperature and
                luminosity are the averages of {MAIN_SEQUENCE_SOURCE.label}: a model, not data about{" "}
                {inProse(hostName)}.
              </Hint>
            </span>
            <input
              type="range"
              min={0}
              max={MAIN_SEQUENCE.length - 1}
              step={1}
              value={step}
              onChange={(event) =>
                onView({ ...view, star: MAIN_SEQUENCE[Number(event.target.value)]?.type })
              }
              aria-valuetext={
                row
                  ? `A ${spectralTypeLabel(row.type)} star`
                  : `${inProse(hostName, true)} as measured`
              }
              className="h-1.5 min-w-0 flex-1 cursor-pointer accent-habitable"
            />
            <span className="w-20 shrink-0 text-right font-mono text-[11px] text-foreground/85 tabular-nums">
              {row ? spectralTypeLabel(row.type) : "as measured"}
            </span>
          </label>
          <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <span>Hotter</span>
            {row && (
              <button
                type="button"
                onClick={() => onView({ ...view, star: undefined })}
                className="rounded-sm text-nebula-soft underline-offset-4 hover:underline"
              >
                Back to {inProse(hostName)}
              </button>
            )}
            <span>Cooler</span>
          </div>
        </>
      )}

      {shown && edges && star && zone ? (
        <dl className="flex flex-col gap-1 text-xs">
          <ZoneRow
            label="Conservative"
            swatch="bg-habitable/45"
            value={`≈ ${edges.conservative}`}
          />
          <ZoneRow label="Optimistic" swatch="bg-habitable/20" value={`≈ ${edges.optimistic}`} />
          <p className="pt-0.5 text-[11px] leading-snug text-muted-foreground">
            By{" "}
            <a href={PAPER.url} className="text-nebula-soft underline-offset-4 hover:underline">
              {PAPER.label}
            </a>
            , for an Earth-mass planet{star.kind === "whatIf" ? ", around " : ", from "}
            {starText(star, hostName, catalogs)}.{beyond ? " It lies beyond this drawing." : inside}
          </p>
        </dl>
      ) : (
        shown && why && <p className="text-[11px] leading-snug text-muted-foreground">{why}</p>
      )}
    </div>
  );
}

/** The Sun's temperature as the main sequence lists it (G2 V), where a slider starts. */
const MAIN_SEQUENCE_SUN_TEMPERATURE = 5770;

/** The main-sequence row nearest a temperature. */
function nearestRow(temperature: number) {
  let best = 0;
  MAIN_SEQUENCE.forEach((row, i) => {
    if (
      Math.abs(row.temperature - temperature) <
      Math.abs(MAIN_SEQUENCE[best].temperature - temperature)
    )
      best = i;
  });
  return best;
}

function ZoneRow({ label, swatch, value }: { label: string; swatch: string; value: string }) {
  return (
    <div className="flex items-center gap-2">
      <span aria-hidden className={cn("h-2.5 w-4 shrink-0 rounded-sm", swatch)} />
      <dt className="w-24 shrink-0 text-muted-foreground">{label}</dt>
      <dd className="font-mono tabular-nums">{value}</dd>
    </div>
  );
}

/**
 * Where the selected planet sits against the zone drawn, by the starlight L / a² gives it,
 * and the archive's own insolation beside it when the two differ by more than 20%.
 */
export function PlanetZone({
  place,
  star,
  insolation,
  catalogs,
}: {
  place: PlanetPlace;
  star: ZoneStar;
  /** The archive's published insolation, if any. */
  insolation: Measurement | undefined;
  catalogs: CatalogInfo[];
}) {
  const whatIf = star.kind === "whatIf";
  const swing = place.swing;
  const facts: Fact[] = [
    {
      label: whatIf ? "Starlight, what-if" : "Starlight, L/a²",
      value: `${approx(place.starlight)} S⊕`,
      source: whatIf
        ? `From the ${spectralTypeLabel(star.from.type)} star's luminosity and the planet's semi-major axis`
        : "Computed from the host's luminosity and the planet's semi-major axis, as the diagram draws them",
    },
    { label: "Habitable zone", value: PLACE_LABELS[place.place], wide: true },
  ];
  if (swing && swing.closest.place !== swing.farthest.place) {
    facts.push({
      label: "Over its orbit",
      value: `${approx(swing.closest.starlight)} to ${roundToSignificant(swing.farthest.starlight)} S⊕`,
      extra: `${PLACE_LABELS[swing.closest.place]} at its closest, ${PLACE_LABELS[swing.farthest.place].toLowerCase()} at its farthest`,
      wide: true,
    });
  }
  const published =
    !whatIf && insolation && typeof insolation.value === "number" ? insolation : undefined;
  if (published && insolationDiffers(published.value as number, place.starlight)) {
    facts.push({
      label: "Archive's insolation",
      value: formatMeasurement(published),
      extra: `More than ${INSOLATION_TOLERANCE * 100}% from L/a²: the paper behind it used its own luminosity and orbit`,
      source: `As the ${catalogShortName(published.source.catalog, catalogs)} publishes it`,
      wide: true,
    });
  }
  return (
    <div className="flex flex-col gap-1.5">
      <Eyebrow>
        <span aria-hidden className="size-1.5 rounded-full bg-habitable/80" />
        Habitable zone
      </Eyebrow>
      <Facts columns={2} facts={facts} />
    </div>
  );
}

/** A planet of the system, placed against the zone, for the notes. */
export interface PlacedPlanet {
  id: string;
  label: string;
  place: PlanetPlace;
}

/**
 * Under the diagram: what the zone drawn is, which planets lie in it, and what the model
 * leaves out. In the server's page, so a reader (or a search engine) gets it without the
 * drawing.
 */
export function ZoneNotes({
  hostName,
  star,
  zone,
  planets,
  catalogs,
  why,
}: {
  hostName: string;
  star: ZoneStar | null;
  zone: HabitableZone | null;
  planets: PlacedPlanet[];
  catalogs: CatalogInfo[];
  why: string | null;
}) {
  const conservative = planets.filter((p) => inZone(p.place.place, "conservative"));
  const optimistic = planets.filter(
    (p) => inZone(p.place.place, "optimistic") && !inZone(p.place.place, "conservative"),
  );
  const names = (list: PlacedPlanet[]) => list.map((p) => p.label).join(", ");
  const edges = zone && edgesText(zone);
  return (
    <section className="flex flex-col gap-3 text-xs leading-relaxed text-muted-foreground">
      <PanelHeading>The habitable zone</PanelHeading>
      {star && zone && edges ? (
        <>
          <p className="max-w-[80ch] text-sm text-foreground/85">
            {star.kind === "whatIf"
              ? `With ${starText(star, hostName, catalogs)}, the`
              : possessive(hostName, true)}{" "}
            habitable zone runs from about {edges.conservative} in the conservative model, and{" "}
            {edges.optimistic} in the optimistic one.{" "}
            {conservative.length > 0
              ? `In the conservative zone: ${names(conservative)}.`
              : "No planet drawn lies in the conservative zone."}{" "}
            {optimistic.length > 0 ? `In the optimistic zone only: ${names(optimistic)}.` : ""}
          </p>
          {clampText(zone, star, hostName) && (
            <p className="max-w-[80ch]">{clampText(zone, star, hostName)}</p>
          )}
        </>
      ) : (
        why && <p className="max-w-[80ch]">{why}</p>
      )}
      <ul className="flex flex-col gap-1.5">
        <li className="flex items-center gap-2.5">
          <span className="h-2.5 w-4 shrink-0 rounded-sm bg-habitable/45" />
          Conservative zone, between the runaway and maximum greenhouse limits
        </li>
        <li className="flex items-center gap-2.5">
          <span className="h-2.5 w-4 shrink-0 rounded-sm bg-habitable/20" />
          Optimistic zone, from the recent Venus to the early Mars limit: where Venus and Mars seem
          to have had liquid water
        </li>
        <li className="flex items-center gap-2.5">
          <span className="w-4 shrink-0 border-t border-dashed border-cool" />
          The Sun's planets, drawn at the same scale around the same center
        </li>
      </ul>
      <p className="max-w-[80ch]">
        The zone is where a planet like Earth, with water and an atmosphere of nitrogen, carbon
        dioxide and water vapour, could keep liquid water on its surface. Its edges come from{" "}
        <a href={PAPER.url} className="text-nebula-soft underline-offset-4 hover:underline">
          {PAPER.label}
        </a>
        's one-dimensional, cloud-free climate models, as starlight for the star's temperature, then
        as distances for its luminosity. Each planet is placed by the starlight its semi-major axis
        gets, L/a²; the archive's insolation comes from each paper's own values, so a planet can
        fall on the other side of an edge there. Being in the zone doesn't make a planet habitable:
        a giant has no surface, and a small planet may have lost its air.
      </p>
      <p className="max-w-[80ch]">
        Another star in the host's place takes its temperature and luminosity from{" "}
        <a
          href={MAIN_SEQUENCE_SOURCE.url}
          className="text-nebula-soft underline-offset-4 hover:underline"
        >
          {MAIN_SEQUENCE_SOURCE.label}
        </a>
        : averages for each type of main-sequence star, not any star's measurements.
      </p>
    </section>
  );
}
