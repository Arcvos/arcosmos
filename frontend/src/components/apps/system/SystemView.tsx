import { useState } from "react";
import { Link } from "@tanstack/react-router";
import type { CatalogInfo, Measurement } from "api/rpc";
import { ArrowRightIcon } from "lucide-react";
import { ApiCallsSheet, pathSegment, type ApiCall } from "#/components/apps/ApiCallsSheet";
import { catalogShortName, formatMeasurement, formatUncertainty } from "#/components/apps/format";
import {
  Hint,
  ObjectLink,
  PanelHeading,
  PanelNote,
  ReferenceLink,
  ResolutionNote,
  Stat,
  TypeBadge,
} from "#/components/apps/parts";
import { Button } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import { OrbitDiagram, type DiagramPlanet } from "./OrbitDiagram";
import { PlanetTable } from "./PlanetTable";
import { SolutionsPanel, type Body } from "./SolutionsPanel";
import { isCalculated, shortName, valueOf } from "./orbits";
import type { ObjectSummary, Planet, SolutionsEntry, SystemBody, SystemStar } from "./types";

const ARCHIVE = "nasa-exoplanet-archive";

/** A star, or a system as a whole, that planets orbit: one orbit card each. */
interface Host {
  object: ObjectSummary;
  measurements: Measurement[];
  planets: Planet[];
  /** `system`: planets that orbit the system as a whole, drawn around its center. */
  kind: "star" | "system";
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

/** A resolved system: an overview, an orbit card per host, its stars, and every published set. */
export function SystemView({
  query,
  origin,
  body,
  solutions,
  compare,
  onCompare,
}: {
  query: string;
  origin: string;
  body: SystemBody;
  solutions: SolutionsEntry[];
  /** The canonical name of the planet or star whose sets are compared, from the URL. */
  compare: string | undefined;
  onCompare: (name: string) => void;
}) {
  const { system, stars } = body.data;
  const { target, found_by: foundBy, catalogs } = body.metadata;
  const hosts = hostsOf(body);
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

  function compareAndScroll(id: string) {
    const b = bodies.find((x) => x.object.id === id);
    if (!b) return;
    onCompare(b.object.canonical_name);
    document.getElementById("solutions")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const calls: ApiCall[] = [
    { label: "System", path: `/objects/${pathSegment(query)}/system`, body },
    ...solutions.map((s) => ({
      label: bodies.find((b) => b.object.id === s.id)?.object.canonical_name ?? s.id,
      path: `/objects/${s.id}/solutions`,
      body: s.body,
    })),
  ];

  return (
    <div className="flex flex-col gap-6">
      <ResolutionNote resolution={body.metadata.resolution} catalogs={catalogs} to="/apps/system" />

      <Card className="gap-5 px-5 py-5 sm:px-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 flex-col gap-2">
            <TypeBadge type={name.object_type} className="self-start" />
            <h2 className="font-display text-[clamp(1.75rem,4vw,2.75rem)] leading-none font-black font-stretch-125% wrap-break-word">
              {name.canonical_name}
            </h2>
            <FoundBy foundBy={foundBy} target={target} system={system?.object ?? null} />
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <ApiCallsSheet origin={origin} calls={calls} />
            <Button asChild variant="ghost" size="sm" className="text-nebula-soft">
              <Link to="/apps/lookup" search={{ q: name.id }}>
                Object lookup
                <ArrowRightIcon data-icon="inline-end" />
              </Link>
            </Button>
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 border-t border-border/70 pt-5 sm:grid-cols-4">
          <Stat label={stars.length === 1 ? "Star" : "Stars"} value={stars.length} />
          <Stat label={planets.length === 1 ? "Planet" : "Planets"} value={planets.length} />
          <Stat label="Published parameter sets" value={totalSets} />
          <Stat label="Catalogs" value={catalogs.length} />
        </dl>
        {body.metadata.stars_truncated && (
          <p className="text-xs text-muted-foreground">
            SIMBAD lists more stars under {name.canonical_name}; only the first {stars.length} are
            shown.
          </p>
        )}
      </Card>

      {hosts.length === 0 ? (
        <Card className="px-5 py-5 sm:px-6">
          <PanelNote>
            No planets are known around {name.canonical_name}
            {stars.length > 1 ? "'s stars" : ""}. Planets come from the NASA Exoplanet Archive,
            matched to their host star by name.
          </PanelNote>
        </Card>
      ) : (
        hosts.map((host) => (
          <HostCard
            key={host.object.id}
            host={host}
            catalogs={catalogs}
            setCounts={setCounts}
            selectedId={selected?.object.id ?? null}
            onSelect={(id) => {
              const b = bodies.find((x) => x.object.id === id);
              if (b) onCompare(b.object.canonical_name);
            }}
            onCompare={compareAndScroll}
            hasStars={stars.length > 0}
          />
        ))
      )}

      {system && stars.length > 0 && (
        <StarsSection system={system.object} stars={stars} catalogs={catalogs} />
      )}

      {selected && (
        <section id="solutions" className="flex scroll-mt-24 flex-col gap-3">
          <PanelHeading>Every published parameter set</PanelHeading>
          <SolutionsPanel
            bodies={bodies}
            selectedId={selected.object.id}
            onSelect={(id) => {
              const b = bodies.find((x) => x.object.id === id);
              if (b) onCompare(b.object.canonical_name);
            }}
            catalogs={catalogs}
          />
        </section>
      )}
    </div>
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
      <p className="text-sm text-muted-foreground">
        <ObjectLink object={target} /> is a planet, so this is the system of the star it orbits.
      </p>
    );
  }
  if (foundBy === "parent" && system) {
    return (
      <p className="text-sm text-muted-foreground">
        SIMBAD files <ObjectLink object={target} /> under {system.canonical_name}, so this is that
        system.
      </p>
    );
  }
  return null;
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

function toDiagram(planet: Planet): DiagramPlanet | null {
  const a = valueOf(planet.measurements, "semi_major_axis");
  if (!a || a.value <= 0) return null;
  const e = valueOf(planet.measurements, "eccentricity");
  const period = valueOf(planet.measurements, "orbital_period");
  const radius = valueOf(planet.measurements, "radius");
  return {
    id: planet.id,
    name: planet.canonical_name,
    label: shortName(planet.canonical_name),
    a: a.value,
    // An eccentricity that is a limit, or out of range, is drawn as a circle.
    e: e && !e.limit && e.value >= 0 && e.value < 1 ? e.value : 0,
    period: period && period.value > 0 ? period.value : null,
    radius: radius && radius.value > 0 ? radius.value : null,
    radiusCalculated: radius ? isCalculated(radius) : false,
  };
}

/** One host and its planets: facts about the host, the orbit diagram, and the planet table. */
function HostCard({
  host,
  catalogs,
  setCounts,
  selectedId,
  onSelect,
  onCompare,
  hasStars,
}: {
  host: Host;
  catalogs: CatalogInfo[];
  setCounts: Map<string, number>;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onCompare: (id: string) => void;
  hasStars: boolean;
}) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const drawn = host.planets.flatMap((p) => toDiagram(p) ?? []);
  const undrawn = host.planets.filter((p) => !drawn.some((d) => d.id === p.id));
  const facts = HOST_FACTS.flatMap((q) => {
    const m = hostValue(host.measurements, q);
    return m ? [{ quantity: q, m }] : [];
  });
  // Named once when every fact comes from one catalog, else on each fact.
  const factCatalogs = new Set(facts.map((f) => f.m.source.catalog));
  const oneCatalog = factCatalogs.size === 1 ? [...factCatalogs][0] : null;

  return (
    <Card className="gap-0 py-0">
      <div className="grid gap-6 px-5 py-5 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <div className="flex flex-col gap-2">
          <OrbitDiagram
            hostName={host.object.canonical_name}
            planets={drawn}
            selectedId={selectedId}
            hoveredId={hoveredId}
            onHover={setHoveredId}
            onSelect={onSelect}
          />
          {undrawn.length > 0 && (
            <p className="text-center text-xs text-muted-foreground">
              Not drawn, as no semi-major axis is published:{" "}
              {undrawn.map((p) => p.canonical_name).join(", ")}.
            </p>
          )}
        </div>

        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-1">
            <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
              {host.kind === "system" ? "Orbiting the system" : "Host star"}
            </span>
            <h3 className="text-xl font-medium">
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

          {facts.length > 0 && (
            <div className="flex flex-col gap-2">
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
                {facts.map(({ quantity, m }) => {
                  const uncertainty = formatUncertainty(m.uncertainty);
                  return (
                    <div key={quantity} className="flex min-w-0 flex-col gap-0.5">
                      <dt className="text-xs text-muted-foreground">{FACT_LABELS[quantity]}</dt>
                      <dd className="flex flex-col">
                        <span className="font-mono text-sm wrap-break-word tabular-nums">
                          {formatMeasurement(m)}
                        </span>
                        {uncertainty && (
                          <span className="font-mono text-[11px] wrap-break-word text-muted-foreground tabular-nums">
                            {uncertainty}
                          </span>
                        )}
                        {!oneCatalog && (
                          <span className="text-[11px] text-muted-foreground">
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

          <Legend />
        </div>
      </div>

      <div className="border-t border-border/70">
        <PlanetTable
          planets={host.planets}
          setCounts={setCounts}
          selectedId={selectedId}
          hoveredId={hoveredId}
          onHover={setHoveredId}
          onCompare={onCompare}
        />
        <p className="px-4 py-3 text-xs text-muted-foreground">
          The NASA Exoplanet Archive's composite values, exactly as published. Hover a value for the
          paper it comes from.
        </p>
      </div>
    </Card>
  );
}

/** What the diagram's marks mean, and what in it is published and what isn't. */
function Legend() {
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border/70 bg-background/40 p-3.5 text-xs leading-relaxed text-muted-foreground">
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
          <span className="size-1.5 shrink-0 rounded-full bg-muted-foreground mx-0.5" />
          No radius published
        </li>
      </ul>
      <p className="flex gap-1.5">
        <span>
          Orbits are drawn from each planet's semi-major axis and eccentricity. Where each planet
          sits on its orbit, and which way the orbit points, aren't published, so those are
          illustrative. Playing the orbits moves each planet at its published period.
        </span>
        <Hint label="About the log scale">
          The log scale spaces orbits by the logarithm of their size, so close-in and far-out
          planets both fit. It draws every orbit as a circle.
        </Hint>
      </p>
      <p>The star isn't to scale.</p>
    </div>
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
              <Card size="sm" className="w-full gap-2 px-4">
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
