import {
  createFileRoute,
  useNavigate,
  useRouterState,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { AppUnreachable } from "#/components/apps/AppLayout";
import { HzView } from "#/components/apps/hz/HzView";
import { parseSearch, type HzSearch } from "#/components/apps/hz/search";
import { PanelPage } from "#/components/apps/viewport/Viewport";
import { ViewportPanel, type ExampleLink } from "#/components/apps/viewport/ViewportPanel";
import { identifierOf } from "#/lib/identifiers";
import { siteUrl } from "#/lib/site";
import { appHead } from "#/lib/structured-data";
import { viewChart } from "#/server/habitable-zone";

/** Planets and views that show what the chart holds. */
const EXAMPLES: ExampleLink[] = [
  {
    label: "Rocky planets",
    shows: "The planets small enough to be rock, and the few in the zone",
    to: "/apps/habitable-zone",
    search: { sizes: "rocky" },
  },
  {
    label: "Within 50 light-years",
    shows: "The Sun's neighbors' planets, mostly found by radial velocity",
    to: "/apps/habitable-zone",
    search: { ly: "50" },
  },
  {
    label: "Found by transits",
    shows: "Planets close to their stars, crowding the left",
    to: "/apps/habitable-zone",
    search: { method: "transit" },
  },
  {
    label: "TRAPPIST-1",
    shows: "Seven planets around a cool red dwarf, three or four in its zone",
    to: "/apps/habitable-zone",
    search: { q: "TRAPPIST-1" },
  },
  {
    label: "Kepler-186 f",
    shows: "The first Earth-sized planet found in a star's habitable zone",
    to: "/apps/habitable-zone",
    search: { q: "Kepler-186 f" },
  },
  {
    label: "Kepler-452 b",
    shows: "A planet in the zone of a star much like the Sun",
    to: "/apps/habitable-zone",
    search: { q: "Kepler-452 b" },
  },
  {
    label: "TOI-700",
    shows: "A red dwarf with an Earth-sized planet in its zone",
    to: "/apps/habitable-zone",
    search: { q: "TOI-700" },
  },
  {
    label: "Proxima Centauri b",
    shows: "The nearest planet in a zone, with no measured radius",
    to: "/apps/habitable-zone",
    search: { q: "Proxima Centauri b" },
  },
];

export const Route = createFileRoute("/apps/habitable-zone")({
  validateSearch: (search: Record<string, unknown>): HzSearch => parseSearch(search),
  // Only a search is loaded on the server. Filters and the selection are applied in the
  // browser, to planets it has already.
  loaderDeps: ({ search }) => ({ q: search.q }),
  loader: ({ deps }) => viewChart({ data: { q: deps.q && identifierOf(deps.q) } }),
  head: ({ loaderData }) => {
    const body = loaderData?.searched?.body;
    const name =
      body && "data" in body
        ? body.metadata.found_by === "host_star"
          ? body.metadata.target.canonical_name
          : (body.data.system?.object.canonical_name ??
            body.data.stars[0]?.object.canonical_name ??
            null)
        : null;
    return appHead("/apps/habitable-zone", {
      title: name
        ? `${name} and the habitable zone | Arcosmos`
        : "Habitable zone chart: every known exoplanet by starlight and star temperature | Arcosmos",
      description: name
        ? `Where ${name} lies against the habitable zone, on a chart of every known exoplanet by the starlight it receives and its star's temperature (Kopparapu et al. 2014).`
        : "An interactive chart of every exoplanet in the NASA Exoplanet Archive with a known starlight, against its star's temperature and the habitable zone (Kopparapu et al. 2014). Find the rocky planets in the zone, filter by size, discovery method and distance, and download any selection as CSV.",
      // The same chart whatever is searched, filtered or selected: one page.
      canonical: siteUrl("/apps/habitable-zone"),
    });
  },
  component: HzPage,
  errorComponent: HzError,
});

function HzPage() {
  const search = Route.useSearch();
  const result = Route.useLoaderData();
  const navigate = useNavigate();
  const pending = useRouterState({ select: (s) => s.status === "pending" });
  return (
    <HzView
      search={search}
      onSearch={(patch) =>
        void navigate({
          to: "/apps/habitable-zone",
          search: (now) => ({ ...now, ...patch }),
          replace: true,
          resetScroll: false,
        })
      }
      result={result}
      pending={pending}
      examples={EXAMPLES}
    />
  );
}

function HzError({ error }: ErrorComponentProps) {
  const search = Route.useSearch();
  console.error(error);
  return (
    <PanelPage
      pending={false}
      panel={
        <ViewportPanel
          inline
          to="/apps/habitable-zone"
          q={search.q}
          pending={false}
          placeholder="Planet or star name"
          searchLabel="Planet or star to find on the chart"
          submitLabel="Find it"
          header={null}
        />
      }
    >
      <AppUnreachable app="habitable zone chart" />
    </PanelPage>
  );
}
