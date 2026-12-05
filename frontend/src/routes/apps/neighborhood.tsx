import { createFileRoute, useRouterState, type ErrorComponentProps } from "@tanstack/react-router";
import { pathSegment } from "#/components/apps/ApiCallsSheet";
import { AppUnreachable } from "#/components/apps/AppLayout";
import { DEFAULT_RADIUS, Filters } from "#/components/apps/neighborhood/Filters";
import { NeighborhoodView, nearbyQuery } from "#/components/apps/neighborhood/NeighborhoodView";
import type { MapSearch } from "#/components/apps/neighborhood/StarDetails";
import type { NeighborhoodResult } from "#/components/apps/neighborhood/types";
import { QueryProblem } from "#/components/apps/QueryProblem";
import type { Example } from "#/components/apps/SearchForm";
import { PanelPage } from "#/components/apps/viewport/Viewport";
import { ViewportPanel } from "#/components/apps/viewport/ViewportPanel";
import { counted, distanceWords, inProse } from "#/components/apps/head-text";
import { siteUrl } from "#/lib/site";
import { appHead } from "#/lib/structured-data";
import { ALL_RADIUS, viewNeighborhood } from "#/server/neighborhood";

interface NeighborhoodSearch {
  /** The center. Left out, the map shows DEFAULT_CENTER's neighborhood. */
  q?: string;
  /** A distance with its unit, `50 ly`. Left out for the default, DEFAULT_RADIUS. */
  radius?: string;
  /** Only the stars with planets. */
  planets?: boolean;
}

/** The map a visit without a query opens on. */
const DEFAULT_CENTER = "Sun";

/** Centers that show what the map handles, offered on the default map. */
const EXAMPLES: Example[] = [
  { query: "Proxima Centauri", shows: "The nearest star to the Sun" },
  { query: "TRAPPIST-1 e", shows: "A planet maps its star's neighborhood" },
  { query: "tau Cet", shows: "A Sun-like star 12 light-years away" },
  { query: "Vega", shows: "A star too bright for Gaia" },
  { query: "Barnard's Star", shows: "The star that moves fastest across our sky" },
  { query: "eps Eri", shows: "A young star with a planet and a debris disk" },
];

/**
 * The title and description of a map: "Stars within 20 light-years of Proxima Centauri", the
 * words people search with, and how many stars it draws. The Sun's own map is the nearest
 * stars to the Sun. `total` is how many stars the search found.
 */
function neighborhoodHead(
  total: number,
  center: string,
  radius: string,
  planets: boolean,
): { title: string; description: string } {
  const around = inProse(center);
  const what = planets ? "Stars with planets" : "Stars";
  if (radius === ALL_RADIUS) {
    return {
      title: `${planets ? "Every star with planets" : "Every star"} within about 400 light-years of the Sun: 3D map | Arcosmos`,
      description: `Every star of the nearby-star catalogs, about 330,000 out to roughly 400 light-years from the Sun, mapped in 3D from their parallaxes and centered on ${around}. Fly among them and pick any star for its distance and color.`,
    };
  }
  const within = `within ${distanceWords(radius)} of ${around}`;
  const title =
    center === DEFAULT_CENTER && radius === DEFAULT_RADIUS && !planets
      ? "3D map of the nearest stars to the Sun"
      : `${what} ${within}: 3D map`;
  const count = planets
    ? counted(total, "star with planets", "stars with planets")
    : counted(total, "star");
  return {
    title: `${title} | Arcosmos`,
    description: `The ${count} ${within}, mapped in 3D from their parallaxes. Fly among them, pick any star for its distance and color, and widen the sphere out to 100 light-years or every star in the catalogs.`,
  };
}

/** A search value as a string: the router parses search values as JSON, so ?q=31 is a number. */
function searchString(raw: unknown) {
  return typeof raw === "string" ? raw.trim() : typeof raw === "number" ? String(raw) : "";
}

export const Route = createFileRoute("/apps/neighborhood")({
  validateSearch: (search: Record<string, unknown>): NeighborhoodSearch => {
    const q = searchString(search.q);
    const radius = searchString(search.radius);
    const planets = search.planets === true || search.planets === "true";
    return {
      ...(q && { q }),
      ...(radius && radius !== DEFAULT_RADIUS && { radius }),
      ...(planets && { planets: true }),
    };
  },
  loaderDeps: ({ search }) => ({ q: search.q, radius: search.radius, planets: search.planets }),
  loader: ({ deps }) =>
    viewNeighborhood({
      data: {
        q: deps.q ?? DEFAULT_CENTER,
        radius: deps.radius ?? DEFAULT_RADIUS,
        planets: Boolean(deps.planets),
      },
    }),
  head: ({ loaderData, match }) => {
    const first = loaderData?.first;
    const found = first && "data" in first ? first : null;
    const center = found ? found.metadata.center.object.canonical_name : null;
    // The Sun's map is the app's own; any other center is known by its canonical name. The
    // radius and the planet filter make a different map, so they stay in its address.
    const name = center !== DEFAULT_CENTER ? center : null;
    return appHead("/apps/neighborhood", {
      ...(found && center !== null
        ? neighborhoodHead(
            found.metadata.page.total,
            center,
            match.search.radius ?? DEFAULT_RADIUS,
            Boolean(match.search.planets),
          )
        : {
            title: "Stellar neighborhood | Arcosmos",
            description:
              "A 3D map of the stars around any star within about 400 light-years of the Sun.",
          }),
      canonical: siteUrl("/apps/neighborhood", {
        q: name,
        radius: match.search.radius,
        planets: match.search.planets,
      }),
      noindex: center === null,
    });
  },
  component: NeighborhoodPage,
  errorComponent: NeighborhoodError,
});

function NeighborhoodPage() {
  const { q, radius, planets } = Route.useSearch();
  const result = Route.useLoaderData();
  const pending = useRouterState({ select: (s) => s.status === "pending" });
  const search: MapSearch = { radius, planets };

  if ("error" in result.first) {
    return (
      <PanelPage pending={pending} panel={<Panel q={q} search={search} pending={pending} />}>
        <Problem q={q ?? DEFAULT_CENTER} result={result} />
      </PanelPage>
    );
  }
  return (
    <NeighborhoodView
      q={q}
      search={search}
      result={result}
      first={result.first}
      pending={pending}
      examples={EXAMPLES}
    />
  );
}

/** The panel on its own, at the top of the page, for a query that gave no map. */
function Panel({
  q,
  search,
  pending,
}: {
  q: string | undefined;
  search: MapSearch;
  pending: boolean;
}) {
  return (
    <ViewportPanel
      inline
      to="/apps/neighborhood"
      q={q}
      keep={{ radius: search.radius, planets: search.planets }}
      pending={pending}
      placeholder="Star name or Gaia/HIP ID"
      searchLabel="Star or planet to center the map on"
      submitLabel="Map it"
      header={null}
    >
      <Filters q={q} search={search} />
    </ViewportPanel>
  );
}

function Problem({ q, result }: { q: string; result: NeighborhoodResult }) {
  const { origin, first, query } = result;
  if (!("error" in first)) return null;
  return (
    <QueryProblem
      query={q}
      origin={origin}
      error={first.error}
      calls={[
        {
          label: "Nearby stars",
          path: `/objects/${pathSegment(q)}/nearby?${nearbyQuery(query)}`,
          body: first,
        },
      ]}
      to="/apps/neighborhood"
      examples={EXAMPLES}
    />
  );
}

function NeighborhoodError({ error }: ErrorComponentProps) {
  const { q, radius, planets } = Route.useSearch();
  console.error(error);
  return (
    <PanelPage pending={false} panel={<Panel q={q} search={{ radius, planets }} pending={false} />}>
      <AppUnreachable app="neighborhood map" />
    </PanelPage>
  );
}
