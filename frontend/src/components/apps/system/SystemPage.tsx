// A planetary system's page, at /systems/$slug: the system viewer app on one system. The app's
// own route (/apps/system) shares the examples, the problems and the panel.

import { redirect, type NotFoundRouteProps } from "@tanstack/react-router";
import { pathSegment } from "#/components/apps/ApiCallsSheet";
import { AppUnreachable } from "#/components/apps/AppLayout";
import { counted, inProse, listInProse } from "#/components/apps/head-text";
import { QueryProblem } from "#/components/apps/QueryProblem";
import type { Example } from "#/components/apps/SearchForm";
import { PanelPage } from "#/components/apps/viewport/Viewport";
import { ViewportPanel } from "#/components/apps/viewport/ViewportPanel";
import { siteUrl } from "#/lib/site";
import { appHead } from "#/lib/structured-data";
import type { viewSystemPage } from "#/server/system";
import { zoneViewOf, type ZoneView } from "./search";
import { planetCount, zoneSummaryOf } from "./SystemView";
import type { SystemResult } from "./types";

/** Systems that show what the viewer handles. */
export const SYSTEM_EXAMPLES: Example[] = [
  { query: "TRAPPIST-1 e", shows: "A planet opens its star's system" },
  { query: "Kepler-90", shows: "Eight planets, as many as the Solar System" },
  { query: "55 Cnc", shows: "Orbits from 0.015 to 5.6 AU, on a log scale" },
  { query: "HD 80606", shows: "An orbit with eccentricity 0.93" },
  { query: "HR 8799", shows: "Four directly imaged giants" },
  { query: "Kepler-16", shows: "A planet orbiting two stars" },
  { query: "alf Cen", shows: "Two stars, no known planets" },
];

/** The system a visit to the app without a query opens on. */
export const DEFAULT_SYSTEM = "TRAPPIST-1";

/** A system page's data, once the loader has sent any other key on to the system's own. */
export type SystemPageData = Extract<Awaited<ReturnType<typeof viewSystemPage>>, { kind: "page" }>;

/**
 * A permanent redirect to a system's page, keeping the body compared: the one the reader had
 * picked, else the planet the query named.
 */
export function systemRedirect(
  key: string,
  compare: string | null | undefined,
  zoneView: ZoneView = {},
) {
  return redirect({
    to: "/systems/$slug",
    params: { slug: key },
    search: { ...(compare ? { compare } : {}), ...zoneViewOf(zoneView as Record<string, unknown>) },
    statusCode: 301,
  });
}

/** A system page's head: titled for "TRAPPIST-1 planets" and "TRAPPIST-1 orbits". */
export function systemPageHead(page: SystemPageData | undefined, key: string) {
  const body = page && "data" in page.view.system ? page.view.system : null;
  if (!body) {
    // A key that names nothing, or several things: the page says why.
    return appHead("/apps/system", {
      title: "Exoplanet system viewer | Arcosmos",
      description: "No single star or planet answers to this name.",
      noindex: true,
    });
  }
  const { system, stars } = body.data;
  const name = (system?.object ?? stars[0]?.object ?? body.metadata.target).canonical_name;
  const planets = planetCount(body);
  const one = planets === 1;
  const zone = zoneSummaryOf(body);
  const orbits = one ? "its orbit" : "their orbits";
  // Which planets lie in the conservative zone, by the zone the page draws.
  const inZone = zone
    ? zone.conservative.length > 0
      ? ` ${listInProse(zone.conservative)} ${zone.conservative.length === 1 ? "lies" : "lie"} in its conservative habitable zone.`
      : ` ${one ? "It doesn't lie" : "None lies"} in its conservative habitable zone.`
    : "";
  return appHead("/apps/system", {
    title:
      name === "Sun"
        ? `The Solar System: ${counted(planets, "planet")}, their orbits and habitable zone | Arcosmos`
        : planets > 0
          ? `${name} system: ${counted(planets, "planet")}, ${orbits}${zone ? " and habitable zone" : ""} | Arcosmos`
          : `${name}: no known planets | Arcosmos`,
    description:
      name === "Sun"
        ? `The Sun's ${counted(planets, "planet")} on their orbits, from JPL's orbital elements, with the Sun's habitable zone and the planets' radii from the IAU.${inZone}`
        : planets > 0
          ? `${one ? "The planet" : `The ${counted(planets, "planet")}`} of ${inProse(name)}, drawn on ${orbits} from the NASA Exoplanet Archive${zone ? ", with the star's habitable zone" : ""}, and every parameter set published for ${one ? "it" : "each"} side by side.${inZone}`
          : `No planets are known around ${inProse(name)}.`,
    canonical: siteUrl(`/systems/${key}`),
    // A system with no planets to draw: its stars are the lookup's pages.
    noindex: planets === 0,
  });
}

/** A key that names nothing (a 404): what the viewer says of it, with any suggestions. */
export function SystemNotFound({ data }: NotFoundRouteProps) {
  const page = data as SystemPageData | undefined;
  if (!page || !("error" in page.view.system)) {
    return (
      <PanelPage pending={false} panel={<SystemPanel q={undefined} pending={false} />}>
        {null}
      </PanelPage>
    );
  }
  return <SystemProblem query={page.query} view={page.view} pending={false} />;
}

/** What the viewer shows for a query that found no system, under its search box. */
export function SystemProblem({
  query,
  q = query,
  view,
  pending,
}: {
  /** The query sent. */
  query: string;
  /** The query as the reader wrote it, for the search box. */
  q?: string;
  view: SystemResult;
  pending: boolean;
}) {
  const { origin, system } = view;
  if (!("error" in system)) return null;
  return (
    <PanelPage pending={pending} panel={<SystemPanel q={q} pending={pending} />}>
      <QueryProblem
        query={query}
        origin={origin}
        error={system.error}
        calls={[{ label: "System", path: `/objects/${pathSegment(query)}/system`, body: system }]}
        to="/apps/system"
        examples={SYSTEM_EXAMPLES}
      />
    </PanelPage>
  );
}

/** The panel on its own, at the top of the page, for a query that found no system. */
export function SystemPanel({ q, pending }: { q: string | undefined; pending: boolean }) {
  return (
    <ViewportPanel
      inline
      to="/apps/system"
      q={q}
      pending={pending}
      placeholder="Star, planet or Gaia/HIP ID"
      searchLabel="Star or planet whose system to show"
      submitLabel="View system"
      header={null}
    />
  );
}

/** The viewer when the API couldn't be reached. */
export function SystemUnreachable({ q }: { q?: string }) {
  return (
    <PanelPage pending={false} panel={<SystemPanel q={q} pending={false} />}>
      <AppUnreachable app="system viewer" />
    </PanelPage>
  );
}
