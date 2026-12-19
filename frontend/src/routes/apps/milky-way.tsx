import { createFileRoute, useRouterState, type ErrorComponentProps } from "@tanstack/react-router";
import { pathSegment } from "#/components/apps/ApiCallsSheet";
import { AppUnreachable } from "#/components/apps/AppLayout";
import { GaiaView, nearbyQuery } from "#/components/apps/gaia/GaiaView";
import type { GaiaResult } from "#/components/apps/gaia/types";
import { QueryProblem } from "#/components/apps/QueryProblem";
import type { Example } from "#/components/apps/SearchForm";
import { PanelPage } from "#/components/apps/viewport/Viewport";
import { ViewportPanel } from "#/components/apps/viewport/ViewportPanel";
import { siteUrl } from "#/lib/site";
import { appHead } from "#/lib/structured-data";
import { viewGaia } from "#/server/gaia";

interface MapSearch {
  /** A star to fly to and pick. The map is always around the Sun. */
  q?: string;
  /** For measuring a device: pins the Gaia field's budget, as `800k` or `1.5m` (field/budget.ts). */
  budget?: string;
  /** For measuring a device: shows frame times and the field's budget over the map (PerfReadout). */
  perf?: true;
}

/** Whether a flag is set: `?perf`, `?perf=1`, not `?perf=0` or `?perf=false`. */
function searchFlag(raw: unknown) {
  return raw !== undefined && raw !== false && raw !== 0 && raw !== "0" && raw !== "false";
}

/**
 * How many stars the field's octree holds: 968,637,492 in gaia/dr4/v1, the build FIELD_BASE
 * names (components/apps/gaia/field/loader.ts). The map counts them itself once the index loads;
 * the page's title can't, so a new build changes it here.
 */
const STARS = "969 million";

/** The map's origin, whose neighbors the nearby-stars catalogs name. */
const ORIGIN = "Sun";
/**
 * How far from the Sun the map draws the nearby-stars catalogs' stars, named, with their
 * planets and the bright stars Gaia lacks. The Gaia field draws every other star.
 */
const OWN_RADIUS = "20 ly";

/** Stars to try, offered where the map can't be drawn (the map itself offers none). */
const EXAMPLES: Example[] = [
  { query: "Proxima Centauri", shows: "The nearest star to the Sun" },
  { query: "TRAPPIST-1 e", shows: "A planet: the map flies to its star" },
  { query: "tau Cet", shows: "A Sun-like star 12 light-years away" },
  { query: "Vega", shows: "A star too bright for Gaia" },
  { query: "Barnard's Star", shows: "The star that moves fastest across our sky" },
  { query: "eps Eri", shows: "A young star with a planet and a debris disk" },
];

/** A search value as a string: the router parses search values as JSON, so ?q=31 is a number. */
function searchString(raw: unknown) {
  return typeof raw === "string" ? raw.trim() : typeof raw === "number" ? String(raw) : "";
}

// The Milky Way map: the stars Gaia measured, and those it can't, from Hipparcos, the nearby-stars
// catalogs and papers. It was called Gaia until 2026-12-19, when it moved from /apps/gaia
// (gaia.ts). Its code still is: components/apps/gaia and server/gaia.ts.
export const Route = createFileRoute("/apps/milky-way")({
  validateSearch: (search: Record<string, unknown>): MapSearch => {
    const q = searchString(search.q);
    const budget = searchString(search.budget);
    return {
      ...(q ? { q } : {}),
      ...(budget ? { budget } : {}),
      ...(searchFlag(search.perf) ? { perf: true as const } : {}),
    };
  },
  // The same stars whatever the query: a query only flies the map (GaiaView, find).
  loader: () => viewGaia({ data: { q: ORIGIN, radius: OWN_RADIUS, planets: false } }),
  // A query only flies the map, so every page of it is the app's own.
  head: () =>
    appHead("/apps/milky-way", {
      title: `Milky Way map: ${STARS} stars in 3D | Arcosmos`,
      description: `Fly through ${STARS} stars of our galaxy in 3D and pick any to see what it is. Built on ESA's Gaia DR4, with the brightest stars from Hipparcos and published papers.`,
      canonical: siteUrl("/apps/milky-way"),
    }),
  component: MapPage,
  errorComponent: MapError,
});

function MapPage() {
  const { q, budget, perf } = Route.useSearch();
  const result = Route.useLoaderData();
  const pending = useRouterState({ select: (s) => s.status === "pending" });

  if ("error" in result.first) {
    return (
      <PanelPage pending={pending} panel={<Panel q={q} pending={pending} />}>
        <Problem result={result} />
      </PanelPage>
    );
  }
  return (
    <GaiaView
      q={q}
      budget={budget}
      perf={perf}
      result={result}
      first={result.first}
      pending={pending}
    />
  );
}

/** The panel on its own, at the top of the page, when the map can't be drawn. */
function Panel({ q, pending }: { q: string | undefined; pending: boolean }) {
  return (
    <ViewportPanel
      inline
      to="/apps/milky-way"
      q={q}
      pending={pending}
      placeholder="Star name or Gaia/HIP ID"
      searchLabel="Star or planet to fly to"
      submitLabel="Fly to it"
      header={null}
    />
  );
}

function Problem({ result }: { result: GaiaResult }) {
  const { origin, first, query } = result;
  if (!("error" in first)) return null;
  return (
    <QueryProblem
      query={ORIGIN}
      origin={origin}
      error={first.error}
      calls={[
        {
          label: "Nearby stars",
          path: `/objects/${pathSegment(ORIGIN)}/nearby?${nearbyQuery(query)}`,
          body: first,
        },
      ]}
      to="/apps/milky-way"
      examples={EXAMPLES}
    />
  );
}

function MapError({ error }: ErrorComponentProps) {
  const { q } = Route.useSearch();
  console.error(error);
  return (
    <PanelPage pending={false} panel={<Panel q={q} pending={false} />}>
      <AppUnreachable app="Milky Way map" />
    </PanelPage>
  );
}
