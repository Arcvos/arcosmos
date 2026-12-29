import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { roundToSignificant, type HabitableZone } from "@arcosmos/astronomy";
import type { CatalogInfo, Measurement } from "api/rpc";
import { ArrowRightIcon, FileTextIcon, TableIcon } from "lucide-react";
import { cn } from "cn";
import { inProse } from "#/components/apps/head-text";
import { pathSegment, type ApiCall } from "#/components/apps/ApiCallsSheet";
import {
  catalogShortName,
  formatMeasurement,
  formatPublished,
  formatUncertainty,
  oneSigma,
} from "#/components/apps/format";
import { inLightYears } from "#/components/apps/pick/starInfo";
import {
  CompactUncertainty,
  Hint,
  ObjectLink,
  PanelHeading,
  PanelNote,
  ReferenceLink,
  ResolutionNote,
  TypeBadge,
} from "#/components/apps/parts";
import type { Example } from "#/components/apps/SearchForm";
import { BesideIcon, CardPart, PickSection, Tile, Tiles } from "#/components/apps/viewport/card";
import { segment, SEGMENTS } from "#/components/ui/controls";
import { Facts, FINE_PRINT, type Fact as KeyFact } from "#/components/ui/facts";
import { AppPage, PageBody, PanelPage, Stage, Viewport } from "#/components/apps/viewport/Viewport";
import {
  Notices,
  ViewportPanel,
  type HelpItem,
  type Notice,
  type PanelHeader,
} from "#/components/apps/viewport/ViewportPanel";
import { stepAt } from "#/components/labs/engine";
import { LabActivity } from "#/components/labs/LabActivity";
import { LabFind } from "#/components/labs/LabFind";
import { useAnswers } from "#/components/labs/useAnswers";
import type { HzLab, PickedPlanet, Situation } from "#/components/apps/hz/lab";
import { planetRadius } from "#/components/apps/sizes/radius";
import { PLAIN_BUTTON } from "#/components/ui/looks";
import { Card } from "#/components/ui/card";
import { idPath } from "#/lib/object-paths";
import { objectLink } from "#/lib/object-routes";
import { PlanetZone, ZoneControls, ZoneNotes, type PlacedPlanet } from "./HabitableZone";
import { MarkPlanets, OrbitsInWords } from "./InWords";
import { OrbitControls, OrbitDiagram, canPlay, scaleFor } from "./OrbitDiagram";
import { PlanetTable } from "./PlanetTable";
import { SolutionsPanel, type Body } from "./SolutionsPanel";
import { mainSequenceStar } from "./main-sequence";
import { diagramPlanet, drawingReach, type DiagramPlanet, type OrbitScale } from "./orbits";
import type { ZoneView } from "./search";
import type { ObjectSummary, Planet, SolutionsEntry, SystemBody, SystemStar } from "./types";
import { useSolarSystem } from "./useSolarSystem";
import {
  PLACE_LABELS,
  edgesOf,
  hostStar,
  planetPlace,
  solarOverlay,
  whatIfStar,
  zoneOf,
  type PlanetPlace,
  type ZoneStar,
} from "./zone";

const ARCHIVE = "nasa-exoplanet-archive";

/** No distances or orbits beyond the planets': one array each, so a memo keeps. */
const NO_RADII: number[] = [];
const NO_OVERLAY: never[] = [];

/** A star, or a system as a whole, that planets orbit: one orbit diagram each. */
interface Host {
  object: ObjectSummary;
  measurements: Measurement[];
  planets: Planet[];
  /** `system`: planets that orbit the system as a whole, drawn around its center. */
  kind: "star" | "system";
}

/** How many planets the system draws: every host's, as the viewer counts them. */
export function planetCount(body: SystemBody) {
  return hostsOf(body).reduce((n, host) => n + host.planets.length, 0);
}

/**
 * The habitable zone of the first star whose planets are drawn, as its own measurements give
 * it, and which of those planets lie in it: for the page's head. Null without a zone.
 */
export function zoneSummaryOf(body: SystemBody) {
  const host = hostsOf(body).find((h) => h.kind === "star");
  const star = host && hostStar(host.measurements);
  if (!host || !star) return null;
  const placed = host.planets.flatMap((p) => {
    const d = diagramPlanet(p);
    return d ? [{ name: p.canonical_name, place: planetPlace(star, d.a, d.e).place }] : [];
  });
  if (placed.length === 0) return null;
  return {
    hostName: host.object.canonical_name,
    conservative: placed.filter((p) => p.place === "conservative").map((p) => p.name),
  };
}

function hostsOf(body: SystemBody): Host[] {
  const { system, stars, system_planets: systemPlanets } = body.data;
  return [
    ...stars.flatMap((s): Host[] =>
      s.planets.length > 0
        ? [{ object: s.object, measurements: s.measurements, planets: s.planets, kind: "star" }]
        : [],
    ),
    ...(system && systemPlanets.length > 0
      ? [
          {
            object: system.object,
            measurements: system.measurements,
            planets: systemPlanets,
            kind: "system" as const,
          },
        ]
      : []),
  ];
}

/**
 * A resolved system. With planets to draw, the orbit diagram fills a Viewport, the panel
 * over it; without, the panel heads the page. Below come the host's facts and planets, the
 * system's stars, and every published parameter set. Given a lab's activity, it runs in the
 * labs' frame instead (LabActivity): the diagram fills it, and the step's card holds the step,
 * the viewer's controls and the planet picked.
 */
export function SystemView({
  q,
  query,
  origin,
  body,
  solutions,
  compare,
  onCompare,
  pending,
  examples,
  zoneView = {},
  onZoneView,
  onSearch,
  lab,
}: {
  /** The query in the URL; none for the default system. */
  q: string | undefined;
  /** The query sent, for the API calls. */
  query: string;
  origin: string;
  body: SystemBody;
  solutions: SolutionsEntry[];
  /** The canonical name of the planet or star whose sets are compared, from the URL. */
  compare: string | undefined;
  onCompare: (name: string) => void;
  pending: boolean;
  examples?: Example[];
  /** The habitable zone's view, from the URL. */
  zoneView?: ZoneView;
  /** Sets the zone's view; without it, the zone's controls aren't shown. */
  onZoneView?: (view: ZoneView) => void;
  /** Shows a search's system in place, on a page that isn't this app's (a lab's). */
  onSearch?: (q: string) => void;
  /**
   * An activity of the habitable zone lab to run on the system, in the labs' frame. The
   * zone's controls show only for a step that sets them, and a task's clicks mark planets.
   */
  lab?: HzLab;
}) {
  const { system, stars } = body.data;
  const { target, found_by: foundBy, catalogs } = body.metadata;
  const hosts = useMemo(() => hostsOf(body), [body]);
  const planets = hosts.flatMap((h) => h.planets);
  const name = system?.object ?? stars[0]?.object ?? target;

  const byId = new Map(solutions.map((s) => [s.id, s]));
  const setCount = (id: string) => {
    const entry = byId.get(id);
    return entry && "data" in entry.body ? entry.body.data.length : 0;
  };
  const setCounts = new Map(planets.map((p) => [p.id, setCount(p.id)]));
  const totalSets = solutions.reduce(
    (sum, s) => sum + ("data" in s.body ? s.body.data.length : 0),
    0,
  );

  // Planets first, by host, then the hosts themselves.
  const bodies: Body[] = [
    ...hosts.flatMap((h) =>
      h.planets.map((p): Body => ({ object: p, kind: "planet", entry: byId.get(p.id) })),
    ),
    ...hosts.map((h): Body => ({ object: h.object, kind: "star", entry: byId.get(h.object.id) })),
  ].filter((b) => b.entry);
  // The body named in the URL, else the planet asked for, else the first planet.
  const selected =
    bodies.find((b) => b.object.canonical_name === compare) ??
    bodies.find((b) => b.kind === "planet" && b.object.id === target.id) ??
    bodies[0];

  // The host drawn: the one the selected planet orbits, unless another was picked.
  const [hostId, setHostId] = useState<string | null>(null);
  const selectedHost = hosts.find((h) => h.planets.some((p) => p.id === selected?.object.id));
  const host = hosts.find((h) => h.object.id === hostId) ?? selectedHost ?? hosts[0];
  const drawn = useMemo(
    () => (host ? host.planets.flatMap((p) => diagramPlanet(p) ?? []) : []),
    [host],
  );
  const undrawn = host ? host.planets.filter((p) => !drawn.some((d) => d.id === p.id)) : [];

  // The habitable zone: the host's as measured, unless another star is put in its place.
  // The drawing reaches the host's own zone, so the planets stay put as the star changes.
  const zoneShown = zoneView.zone !== false;
  const isSun = host?.object.canonical_name === "Sun";
  const zoneState = useMemo(() => {
    const measured = host?.kind === "star" ? hostStar(host.measurements) : null;
    const row = mainSequenceStar(zoneView.star);
    const star = row ? whatIfStar(row) : measured;
    return {
      measured,
      star,
      zone: star ? zoneOf(star) : null,
      radii: measured ? edgesOf(zoneOf(measured)) : [],
    };
  }, [host, zoneView.star]);
  const radii = zoneShown ? zoneState.radii : NO_RADII;
  const zoneWhy =
    !host || zoneState.measured
      ? null
      : host.kind === "system"
        ? `No habitable zone is drawn around ${host.object.canonical_name}'s center: these planets orbit more than one star, and the zone depends on all their light.`
        : `No habitable zone is drawn: Arcosmos holds no luminosity and temperature for ${inProse(host.object.canonical_name)}.`;

  // The Sun's planets, drawn over the system at the same scale, when asked for.
  const sunWanted = zoneView.sun === true && !isSun;
  const solar = useSolarSystem(sunWanted);
  const reach = drawingReach(drawn, radii);
  const solarOrbits = solar.status === "done" ? solar.orbits : null;
  const overlay = useMemo(
    () => (sunWanted && solarOrbits ? solarOverlay(solarOrbits, reach) : NO_OVERLAY),
    [sunWanted, solarOrbits, reach],
  );
  const zoneStar = zoneState.star;
  const innermost = drawn.reduce<DiagramPlanet | null>(
    (inner, p) => (!inner || p.a * (1 - p.e) < inner.a * (1 - inner.e) ? p : inner),
    null,
  );
  const placed: PlacedPlanet[] = zoneStar
    ? drawn.map((p) => ({ id: p.id, label: p.label, place: planetPlace(zoneStar, p.a, p.e) }))
    : [];

  const [scaleChoice, setScaleChoice] = useState<OrbitScale | null>(null);
  const [playing, setPlaying] = useState(false);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  // A new system or host starts at the scale its orbits read best on, not playing.
  const shownKey = `${body.data.system?.object.id ?? target.id}:${host?.object.id}`;
  const [shown, setShown] = useState(shownKey);
  if (shown !== shownKey) {
    setShown(shownKey);
    setScaleChoice(null);
    setPlaying(false);
  }
  // The Sun's planets count too: beside TRAPPIST-1, Mercury alone is 33 times b's distance.
  const scale = scaleChoice ?? scaleFor(drawn, [...radii, ...overlay.map((o) => o.a)]);

  // An activity's step, or its report one past the last. In a step that asks for planets
  // (a task), each click marks a planet or unmarks it; a new step starts with none marked.
  const activity = lab?.activity ?? null;
  const { index: stepIndex, step } = activity
    ? stepAt(activity, lab?.index ?? 0)
    : { index: 0, step: null };
  const stepKey = activity ? `${activity.id}:${stepIndex}` : "";
  const answers = useAnswers(lab ? `${lab.id}/${lab.activity.id}` : null);
  const marking = step?.question.kind === "task";
  const [marked, setMarked] = useState<string[]>([]);
  const [markedStep, setMarkedStep] = useState(stepKey);
  if (markedStep !== stepKey || (marked.length > 0 && !marking)) {
    setMarkedStep(stepKey);
    setMarked([]);
  }

  // What an activity's answers are checked against: the zone, where each planet lies, and
  // the planets marked, in the order marked.
  const situation = useMemo<Situation | null>(() => {
    if (!activity) return null;
    const zone = zoneState.zone;
    if (!host || !zoneStar || !zone)
      return { view: "system", census: null, box: null, picks: [], system: null };
    const places = drawn
      .map((p) => ({ planet: p, place: planetPlace(zoneStar, p.a, p.e) }))
      .sort((x, y) => x.planet.a - y.planet.a);
    const picks = marked.flatMap((id): PickedPlanet[] => {
      const found = places.find((x) => x.planet.id === id);
      return found
        ? [
            {
              name: found.planet.name,
              starlight: found.place.starlight,
              temperature: zoneStar.temperature,
              place: found.place.place,
              clamped: zone.clamped,
              radius: found.planet.radius,
              radiusCalculated: found.planet.radiusCalculated,
              solar: isSun,
            },
          ]
        : [];
    });
    return {
      view: "system",
      census: null,
      box: null,
      picks,
      system: {
        host: host.object.canonical_name,
        luminosity: zoneStar.luminosity,
        temperature: zoneStar.temperature,
        clamped: zone.clamped,
        edges: zone.distance,
        planets: places.map(({ planet, place }) => ({
          name: planet.name,
          a: planet.a,
          starlight: place.starlight,
          place: place.place,
        })),
      },
    };
  }, [activity, host, zoneStar, zoneState.zone, drawn, marked, isSun]);

  function selectBody(id: string) {
    const b = bodies.find((x) => x.object.id === id);
    if (!b) return;
    // Drawn from now on: the host of the planet picked.
    setHostId(null);
    onCompare(b.object.canonical_name);
  }

  function compareAndScroll(id: string) {
    selectBody(id);
    document.getElementById("solutions")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const calls: ApiCall[] = [
    { label: "System", path: `/objects/${pathSegment(query)}/system`, body },
    ...solutions.map((s) => ({
      label: bodies.find((b) => b.object.id === s.id)?.object.canonical_name ?? s.id,
      path: `/objects/${s.id}/solutions`,
      body: s.body,
    })),
    ...(sunWanted && solar.status === "done" ? [solar.call] : []),
  ];

  const hostFacts = host ? factsOf(host) : [];
  const type = host && hostValue(host.measurements, "spectral_type");
  const distance = host && hostValue(host.measurements, "distance");
  const sourceOf = (m: Measurement) =>
    `${catalogShortName(m.source.catalog, catalogs)}${m.source.release ? ` ${m.source.release}` : ""}`;
  const sigma = distance ? oneSigma(distance) : null;
  const away =
    distance &&
    typeof distance.value === "number" &&
    distance.unit === "pc" &&
    inLightYears({
      value: distance.value,
      unit: "pc",
      uncertainty: sigma === null ? null : { value: sigma },
    });
  const facts: KeyFact[] = [
    ...(stars.length > 1 ? [{ label: "Stars", value: stars.length }] : []),
    ...(type
      ? [{ label: "Spectral type", value: String(type.value), source: sourceOf(type) }]
      : []),
    ...(distance && away
      ? [
          {
            label: "Light-years away",
            value: away.value,
            extra: away.error && `± ${away.error}`,
            source: `From the distance ${formatPublished(distance)} ${distance.unit} in ${sourceOf(distance)}.`,
          },
        ]
      : []),
    // The Sun's planets have none: the archive lists exoplanets.
    ...(totalSets > 0
      ? [
          {
            label: "Parameter sets",
            value: totalSets,
            source: "Every set the NASA Exoplanet Archive publishes for these planets and stars",
          },
        ]
      : []),
  ].slice(0, 4);
  // In an activity, a step that reads the zone shows what it's drawn from, and where it lies.
  const zoneFacts: KeyFact[] =
    zoneStar && zoneState.zone
      ? zoneFactsOf(zoneStar, zoneState.zone, sourceOf, host?.object.canonical_name ?? "")
      : [];
  // The app's card. A lab's says whose system it is in words, and shows the zone's
  // facts only for a step that reads them.
  const header: PanelHeader = {
    lead: planets.length > 0 ? "Planets of" : "System of",
    title: name.canonical_name,
    kind: isSun ? "The Solar System" : "Planetary system",
    figure: {
      value: String(planets.length),
      unit: planets.length === 1 ? "known planet" : "known planets",
      source: isSun
        ? "The Sun's planets, as the IAU lists them."
        : "The NASA Exoplanet Archive's confirmed planets, matched to their host star by name.",
    },
    note: <FoundBy foundBy={foundBy} target={target} system={system?.object ?? null} />,
    facts,
    origin,
    calls,
  };
  const notices: Notice[] = [
    ...(undrawn.length > 0
      ? [
          {
            tone: "info" as const,
            text: `Not drawn, as Arcosmos holds no semi-major axis for them: ${undrawn.map((p) => p.canonical_name).join(", ")}.`,
          },
        ]
      : []),
    ...(body.metadata.stars_truncated
      ? [
          {
            tone: "info" as const,
            text: `SIMBAD lists more stars under ${name.canonical_name}; only the first ${stars.length} are shown.`,
          },
        ]
      : []),
    ...(zoneShown && zoneState.zone?.clamped
      ? [
          {
            tone: "info" as const,
            text:
              zoneState.star?.kind === "whatIf"
                ? `The habitable zone's model covers 2600 to 7200 K; this star's zone is the one for ${zoneState.zone.temperature} K.`
                : `${inProse(host?.object.canonical_name ?? "", true)}'s ${Math.round(zoneState.star?.temperature ?? 0)} K is outside the 2600 to 7200 K the habitable zone's model covers, so its zone is drawn as for a ${zoneState.zone.temperature} K star.`,
          },
        ]
      : []),
  ];

  // Whose orbits to draw, the scale and play, and the zone's controls (in an
  // activity, only for a step that sets `controls`).
  const controls = (
    <>
      {host && drawn.length > 0 && (
        <CardPart
          label="Distance scale"
          hint={
            <Hint label="About the scales">
              Linear draws every distance true to the others. Log gives each tenfold step outward
              the same room, so planets close to their star and far from it show together.
            </Hint>
          }
        >
          {hosts.length > 1 && (
            <div
              role="group"
              aria-label="Whose orbits to draw"
              className={cn(SEGMENTS, "flex-wrap")}
            >
              {hosts.map((h) => (
                <button
                  key={h.object.id}
                  type="button"
                  aria-pressed={h === host}
                  onClick={() => setHostId(h.object.id)}
                  className={segment(h === host)}
                >
                  {h.kind === "system"
                    ? `${h.object.canonical_name} (system)`
                    : h.object.canonical_name}
                </button>
              ))}
            </div>
          )}
          <OrbitControls
            scale={scale}
            onScale={setScaleChoice}
            playing={playing}
            onPlay={setPlaying}
            playable={canPlay(drawn)}
          />
        </CardPart>
      )}
      {host && drawn.length > 0 && onZoneView && (!activity || step?.controls) && (
        <CardPart>
          <ZoneControls
            view={zoneView}
            onView={onZoneView}
            hostName={host.object.canonical_name}
            isSun={isSun}
            measured={zoneState.measured}
            star={zoneState.star}
            zone={zoneState.zone}
            reach={reach}
            innermost={innermost}
            solar={solar}
            why={zoneWhy}
            catalogs={catalogs}
          />
        </CardPart>
      )}
    </>
  );

  const panel = (inline: boolean) => (
    <ViewportPanel
      to="/apps/system"
      q={q}
      onSearch={onSearch}
      pending={pending}
      placeholder="Star, planet or Gaia/HIP ID"
      searchLabel="Star or planet whose system to show"
      submitLabel="View system"
      header={header}
      notices={notices}
      examples={examples}
      inline={inline}
      help={orbitHelp}
      // A planet is always picked, the first until another is, so the system leads.
      pickLast
    >
      {controls}
    </ViewportPanel>
  );

  const details = (
    <>
      <ResolutionNote resolution={body.metadata.resolution} catalogs={catalogs} to="/apps/system" />

      {hosts.length === 0 ? (
        <Card>
          <PanelNote>
            No planets are known around {name.canonical_name}
            {stars.length > 1 ? "'s stars" : ""}. Planets come from the NASA Exoplanet Archive,
            matched to their host star by name.
          </PanelNote>
        </Card>
      ) : (
        hosts.map((h) => (
          <HostCard
            key={h.object.id}
            host={h}
            catalogs={catalogs}
            facts={h === host ? hostFacts : factsOf(h)}
            setCounts={setCounts}
            selectedId={selected?.object.id ?? null}
            hoveredId={hoveredId}
            onHover={setHoveredId}
            onCompare={compareAndScroll}
            hasStars={stars.length > 0}
          />
        ))
      )}

      {hosts.length > 0 && <Legend />}

      {host && drawn.length > 0 && (
        <ZoneNotes
          hostName={host.object.canonical_name}
          star={zoneState.star}
          zone={zoneState.zone}
          planets={placed}
          catalogs={catalogs}
          why={zoneWhy}
        />
      )}

      {system && stars.length > 0 && (
        <StarsSection system={system.object} stars={stars} catalogs={catalogs} />
      )}

      {selected && totalSets > 0 && (
        <section id="solutions" className="flex scroll-mt-24 flex-col gap-3">
          <PanelHeading>Every published parameter set</PanelHeading>
          <SolutionsPanel
            bodies={bodies}
            selectedId={selected.object.id}
            onSelect={selectBody}
            catalogs={catalogs}
          />
        </section>
      )}
    </>
  );

  const picked =
    selected?.kind === "planet" ? planets.find((p) => p.id === selected.object.id) : null;
  const pickedPlace = picked && placed.find((p) => p.id === picked.id);
  const pickedZone =
    picked && pickedPlace && zoneStar
      ? {
          place: pickedPlace.place,
          star: zoneStar,
          insolation: picked.measurements.find(
            (m) => m.quantity === "insolation_flux" && m.source.catalog === ARCHIVE,
          ),
        }
      : null;

  /** A planet clicked on its orbit, or pressed by name: marked too, in a step that marks them. */
  function choose(id: string) {
    if (marking) {
      setMarked((m) => (m.includes(id) ? m.filter((x) => x !== id) : [...m, id]));
    }
    selectBody(id);
  }

  const diagram = host && drawn.length > 0 && (
    <Stage className="p-2 sm:p-6">
      <OrbitDiagram
        key={host.object.id}
        hostName={host.object.canonical_name}
        planets={drawn}
        scale={scale}
        playing={playing}
        selectedId={selected?.object.id ?? null}
        hoveredId={hoveredId}
        onHover={setHoveredId}
        onSelect={choose}
        zone={zoneShown ? zoneState.zone : null}
        radii={radii}
        overlay={overlay}
        marked={marking ? marked : null}
      />
    </Stage>
  );

  // In a lab, the frame's (components/labs/LabActivity.tsx): the step's card holds the
  // viewer's controls, the step's facts and the planet picked, and its search shows another
  // system in place. Nothing is below the frame.
  if (lab && activity) {
    return (
      <LabActivity
        activity={activity}
        index={stepIndex}
        situation={situation}
        answers={answers}
        link={lab.link}
        source={lab.source}
        answerWith={
          marking && diagram && <MarkPlanets planets={drawn} marked={marked} onMark={choose} />
        }
        described={
          host && diagram
            ? () => (
                <OrbitsInWords
                  hostName={inProse(host.object.canonical_name, true)}
                  planets={drawn}
                  overlay={overlay}
                  zone={zoneShown ? zoneState.zone : null}
                />
              )
            : undefined
        }
        drawing={diagram}
        picked={
          diagram &&
          picked && (
            <PlanetSummary
              planet={picked}
              catalogs={catalogs}
              // No page below the frame for its parameter sets to be read on.
              below={false}
              sets={setCounts.get(picked.id) ?? 0}
              zone={zoneShown ? pickedZone : null}
            />
          )
        }
      >
        <p className={FINE_PRINT}>
          The system of {name.canonical_name}.{" "}
          <FoundBy foundBy={foundBy} target={target} system={system?.object ?? null} />
        </p>
        {hosts.length === 0 && (
          <p className={FINE_PRINT}>
            No planets are known around {name.canonical_name}
            {stars.length > 1 ? "'s stars" : ""}, so there are no orbits to draw.
          </p>
        )}
        <Notices notices={notices} />
        {zoneWhy && !step?.controls && <p className={FINE_PRINT}>{zoneWhy}</p>}
        {step?.facts && <Facts facts={zoneFacts} columns={2} />}
        {controls}
        {onSearch && (
          <LabFind
            q={q}
            app="system"
            onSearch={onSearch}
            pending={pending}
            placeholder="Star, planet or Gaia/HIP ID"
            label="Star or planet whose system to show"
            submitLabel="View system"
          />
        )}
      </LabActivity>
    );
  }

  if (!host || drawn.length === 0) {
    return (
      <PanelPage pending={pending} panel={panel(true)}>
        {details}
      </PanelPage>
    );
  }

  return (
    <AppPage>
      <Viewport
        pending={pending}
        panel={panel(false)}
        pick={(fullscreen) =>
          picked && (
            <PlanetSummary
              planet={picked}
              catalogs={catalogs}
              below={!fullscreen}
              sets={setCounts.get(picked.id) ?? 0}
              zone={zoneShown ? pickedZone : null}
            />
          )
        }
      >
        {diagram}
      </Viewport>
      <PageBody>{details}</PageBody>
    </AppPage>
  );
}

/** How the system was reached from the query, when it isn't the object asked for. */
function FoundBy({
  foundBy,
  target,
  system,
}: {
  foundBy: "target" | "host_star" | "parent";
  target: ObjectSummary;
  system: ObjectSummary | null;
}) {
  if (foundBy === "host_star") {
    return (
      <>
        <ObjectLink object={target} /> is a planet, so this is the system of the star it orbits.
      </>
    );
  }
  if (foundBy === "parent" && system) {
    return (
      <>
        SIMBAD files <ObjectLink object={target} /> under {system.canonical_name}, so this is that
        system.
      </>
    );
  }
  return null;
}

/**
 * The zone as a lab's step reads it: the luminosity and temperature it's drawn from, and its
 * two zones' edges. The edges are the model's, printed to three significant digits.
 */
function zoneFactsOf(
  star: ZoneStar,
  zone: HabitableZone,
  sourceOf: (m: Measurement) => string,
  hostName: string,
): KeyFact[] {
  const d = zone.distance;
  const range = (inner: number, outer: number) =>
    `≈ ${roundToSignificant(inner)} to ${roundToSignificant(outer)} AU`;
  const model = `Kopparapu et al. 2014, for an Earth-mass planet${
    zone.clamped
      ? `, with the edges of a ${zone.temperature} K star, the nearest the model covers`
      : ""
  }. Computed by this page.`;
  const whatIf = `A ${star.kind === "whatIf" ? star.from.type : ""} star's, from Pecaut & Mamajek 2013: a model put in ${inProse(hostName)}'s place`;
  return [
    {
      label: "Luminosity",
      value: `≈ ${roundToSignificant(star.luminosity)} L☉`,
      source:
        star.kind === "host"
          ? `${formatMeasurement(star.from.luminosity)} (${sourceOf(star.from.luminosity)}), in solar luminosities`
          : whatIf,
    },
    {
      label: "Temperature",
      value:
        star.kind === "host"
          ? formatMeasurement(star.from.temperature)
          : `${Math.round(star.temperature)} K`,
      source: star.kind === "host" ? sourceOf(star.from.temperature) : whatIf,
    },
    {
      label: "Conservative zone",
      value: range(d.runawayGreenhouse, d.maximumGreenhouse),
      source: `From the runaway greenhouse edge to the maximum greenhouse edge: ${model}`,
    },
    {
      label: "Optimistic zone",
      value: range(d.recentVenus, d.earlyMars),
      source: `From the recent Venus edge to the early Mars edge: ${model}`,
    },
  ];
}

/** A measurement of the host, preferring the archive's, which its planets' values go with. */
function hostValue(measurements: Measurement[], quantity: string) {
  const all = measurements.filter((m) => m.quantity === quantity);
  return all.find((m) => m.source.catalog === ARCHIVE) ?? all[0];
}

const HOST_FACTS = [
  "spectral_type",
  "effective_temperature",
  "radius",
  "mass",
  "distance",
] as const;

const FACT_LABELS: Record<(typeof HOST_FACTS)[number], string> = {
  spectral_type: "Spectral type",
  effective_temperature: "Temperature",
  radius: "Radius",
  mass: "Mass",
  distance: "Distance",
};

interface Fact {
  quantity: (typeof HOST_FACTS)[number];
  m: Measurement;
}

function factsOf(host: Host): Fact[] {
  return HOST_FACTS.flatMap((q) => {
    const m = hostValue(host.measurements, q);
    return m ? [{ quantity: q, m }] : [];
  });
}

/** The diagram's keys and gestures, for the panel's help. */
function orbitHelp(): HelpItem[] {
  return [
    { keys: "Click a planet", does: "Its values, and every published parameter set below" },
    { keys: "Tab, Enter", does: "The same from the keyboard" },
  ];
}

const PLANET_FACTS: [quantity: string, label: string][] = [
  ["semi_major_axis", "Semi-major axis"],
  ["orbital_period", "Period"],
  ["radius", "Radius"],
  ["mass", "Mass"],
  ["equilibrium_temperature", "Temperature"],
];

/** The selected planet, as a section of the card: its key composite values. */
function PlanetSummary({
  planet,
  catalogs,
  below,
  sets,
  zone,
}: {
  planet: Planet;
  catalogs: CatalogInfo[];
  /** The page below the frame can be reached, with the planet's parameter sets on it. */
  below: boolean;
  /** How many parameter sets the archive publishes for it. */
  sets: number;
  /** Where it sits against the habitable zone drawn, if one is. */
  zone: { place: PlanetPlace; star: ZoneStar; insolation: Measurement | undefined } | null;
}) {
  // The archive's composite values, else the first listed (the Sun's planets' compilation).
  const facts = PLANET_FACTS.flatMap(([quantity, label]) => {
    const m = hostValue(planet.measurements, quantity);
    return m ? [{ label, m }] : [];
  });
  // As the size comparison draws a planet: by a radius a paper published.
  const sized = planetRadius(planet) !== null;
  return (
    <PickSection
      label="Selected planet"
      pickKey={planet.id}
      title={planet.canonical_name}
      kind={zone ? PLACE_LABELS[zone.place.place] : "Planet"}
    >
      <Tiles label="What to do with this planet">
        {sized && (
          <Tile asChild>
            <Link
              to="/apps/sizes"
              search={{ a: "Earth", b: planet.id }}
              title="Compare its size with Earth's"
            >
              <BesideIcon />
              Beside Earth
            </Link>
          </Tile>
        )}
        {below && sets > 0 && (
          <Tile asChild>
            <a href="#solutions" title="Every published parameter set, under the diagram">
              <TableIcon />
              {sets === 1 ? "1 set" : `${sets} sets`} of values
            </a>
          </Tile>
        )}
        <Tile asChild>
          <Link {...objectLink(idPath(planet))} title="Every value the API gives for it">
            <FileTextIcon />
            Full page
          </Link>
        </Tile>
      </Tiles>
      {facts.length > 0 ? (
        <Facts
          columns={2}
          facts={facts.map(({ label, m }) => ({
            label,
            value: formatMeasurement(m),
            extra: <CompactUncertainty u={m.uncertainty} />,
          }))}
        />
      ) : (
        <p className={FINE_PRINT}>
          The {catalogShortName(ARCHIVE, catalogs)} publishes no composite orbit or size for it.
        </p>
      )}
      {zone && <PlanetZone {...zone} catalogs={catalogs} />}
    </PickSection>
  );
}

/** One host's facts and its planets, under the diagram. */
function HostCard({
  host,
  catalogs,
  facts,
  setCounts,
  selectedId,
  hoveredId,
  onHover,
  onCompare,
  hasStars,
}: {
  host: Host;
  catalogs: CatalogInfo[];
  facts: Fact[];
  setCounts: Map<string, number>;
  selectedId: string | null;
  hoveredId: string | null;
  onHover: (id: string | null) => void;
  onCompare: (id: string) => void;
  hasStars: boolean;
}) {
  // The planets' values are the archive's, or another catalog's (the Sun's planets').
  const planetCatalogs = new Set(
    host.planets.flatMap((p) => p.measurements.map((m) => m.source.catalog)),
  );
  const fromArchive = planetCatalogs.has(ARCHIVE);
  // Named once when every fact comes from one catalog, else on each fact.
  const factCatalogs = new Set(facts.map((f) => f.m.source.catalog));
  const oneCatalog = factCatalogs.size === 1 ? [...factCatalogs][0] : null;

  return (
    <Card flush>
      <div className="flex flex-col gap-5 px-5 py-5 sm:px-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <span className={FINE_PRINT}>
              {host.kind === "system" ? "Orbiting the system" : "Host star"}
            </span>
            <h3 className="heading text-xl">
              <ObjectLink object={host.object} />
            </h3>
            {host.kind === "system" && (
              <p className="text-sm text-muted-foreground">
                {hasStars
                  ? "These planets orbit the system as a whole, so they're drawn around its center."
                  : `SIMBAD lists no stars under ${host.object.canonical_name}, so its planets are drawn around the system's center.`}
              </p>
            )}
          </div>
          <Link {...objectLink(idPath(host.object))} className={PLAIN_BUTTON}>
            Object lookup
            <ArrowRightIcon />
          </Link>
        </div>

        {facts.length > 0 && (
          <div className="flex flex-col gap-2">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 lg:grid-cols-5">
              {facts.map(({ quantity, m }) => {
                const uncertainty = formatUncertainty(m.uncertainty);
                return (
                  <div key={quantity} className="flex min-w-0 flex-col gap-0.5">
                    <dt className="text-xs text-muted-foreground">{FACT_LABELS[quantity]}</dt>
                    <dd className="flex flex-col">
                      <span className="text-md font-semibold wrap-break-word tabular-nums">
                        {formatMeasurement(m)}
                      </span>
                      {uncertainty && (
                        <span className="text-xs wrap-break-word text-muted-foreground tabular-nums">
                          {uncertainty}
                        </span>
                      )}
                      {!oneCatalog && (
                        <span className="text-xs text-muted-foreground">
                          {catalogShortName(m.source.catalog, catalogs)}
                        </span>
                      )}
                    </dd>
                  </div>
                );
              })}
            </dl>
            {oneCatalog && (
              <p className="text-xs text-muted-foreground">
                As the {catalogShortName(oneCatalog, catalogs)} publishes them.
              </p>
            )}
          </div>
        )}
      </div>

      <div className="border-t">
        <PlanetTable
          planets={host.planets}
          setCounts={setCounts}
          selectedId={selectedId}
          hoveredId={hoveredId}
          onHover={onHover}
          onCompare={onCompare}
        />
        <p className="px-4 py-3 text-xs text-muted-foreground">
          {fromArchive
            ? "The NASA Exoplanet Archive's composite values, exactly as published."
            : `Values exactly as published, from the ${[...planetCatalogs].map((c) => catalogShortName(c, catalogs)).join(" and ")}.`}{" "}
          Hover a value for the paper it comes from.
        </p>
      </div>
    </Card>
  );
}

/** What the diagram's marks mean, and what in it is published and what isn't. */
function Legend() {
  return (
    <section className="flex flex-col gap-3 text-xs leading-relaxed text-muted-foreground">
      <PanelHeading>Reading the diagram</PanelHeading>
      <ul className="flex flex-col gap-1.5">
        <li className="flex items-center gap-2.5">
          <span className="size-2.5 shrink-0 rounded-full bg-nebula-soft" />
          Planet, sized by its published radius
        </li>
        <li className="flex items-center gap-2.5">
          <span className="size-2.5 shrink-0 rounded-full border-[1.5px] border-nebula-soft" />
          Radius the archive calculated from the mass
        </li>
        <li className="flex items-center gap-2.5">
          <span className="mx-0.5 size-1.5 shrink-0 rounded-full bg-muted-foreground" />
          No radius published
        </li>
      </ul>
      <p className="flex max-w-[80ch] gap-1.5">
        <span>
          Orbits are drawn from each planet's semi-major axis and eccentricity. Where each planet
          sits on its orbit, and which way the orbit points, aren't published, so those are
          illustrative. Playing the orbits moves each planet at its published period. The star isn't
          to scale.
        </span>
        <Hint label="About the log scale">
          The log scale spaces orbits by the logarithm of their size, so close-in and far-out
          planets both fit. It draws every orbit as a circle.
        </Hint>
      </p>
    </section>
  );
}

/** The system's stars, as SIMBAD's hierarchy lists them, one level deep. */
function StarsSection({
  system,
  stars,
  catalogs,
}: {
  system: ObjectSummary;
  stars: SystemStar[];
  catalogs: CatalogInfo[];
}) {
  return (
    <section className="flex flex-col gap-3">
      <PanelHeading count={stars.length}>Stars</PanelHeading>
      <PanelNote>
        The stars SIMBAD places in {system.canonical_name}, one level deep. A companion SIMBAD
        doesn't link is missing: Proxima Centauri isn't filed under alpha Centauri, for one.
      </PanelNote>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {stars.map((star) => {
          const type = hostValue(star.measurements, "spectral_type");
          const distance = hostValue(star.measurements, "distance");
          return (
            <li key={star.object.id} className="flex">
              <Card size="sm" className="w-full">
                <div className="flex items-start justify-between gap-2">
                  <ObjectLink object={star.object} className="text-base" />
                  <TypeBadge type={star.object.object_type} />
                </div>
                <dl className="flex flex-col gap-1 text-xs text-muted-foreground">
                  {type && (
                    <div className="flex gap-1.5">
                      <dt>Spectral type</dt>
                      <dd className="font-mono text-foreground/85">
                        {String(type.value)}{" "}
                        <span className="text-muted-foreground">
                          ({catalogShortName(type.source.catalog, catalogs)})
                        </span>
                      </dd>
                    </div>
                  )}
                  {distance && (
                    <div className="flex gap-1.5">
                      <dt>Distance</dt>
                      <dd className="font-mono text-foreground/85">
                        {formatMeasurement(distance)}{" "}
                        <span className="text-muted-foreground">
                          ({catalogShortName(distance.source.catalog, catalogs)})
                        </span>
                      </dd>
                    </div>
                  )}
                  <div className="flex gap-1.5">
                    <dt>Planets</dt>
                    <dd className="font-mono text-foreground/85">{star.planets.length}</dd>
                  </div>
                  {star.membership !== null && (
                    <div className="flex gap-1.5">
                      <dt>Membership</dt>
                      <dd className="font-mono text-foreground/85">{star.membership}%</dd>
                    </div>
                  )}
                  {star.reference && (
                    <div className="flex flex-wrap gap-1.5">
                      <dt>Placed in the system by</dt>
                      <dd>
                        <ReferenceLink reference={star.reference} />
                      </dd>
                    </div>
                  )}
                </dl>
              </Card>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
