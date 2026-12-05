import { createFileRoute, useRouterState, type ErrorComponentProps } from "@tanstack/react-router";
import { pathSegment } from "#/components/apps/ApiCallsSheet";
import { AppUnreachable } from "#/components/apps/AppLayout";
import { QueryProblem } from "#/components/apps/QueryProblem";
import type { Example } from "#/components/apps/SearchForm";
import { counted, inProse } from "#/components/apps/head-text";
import { SystemView, planetCount } from "#/components/apps/system/SystemView";
import { PanelPage } from "#/components/apps/viewport/Viewport";
import { ViewportPanel } from "#/components/apps/viewport/ViewportPanel";
import { siteUrl } from "#/lib/site";
import { appHead } from "#/lib/structured-data";
import { viewSystem } from "#/server/system";

interface SystemSearch {
  q?: string;
  /** The planet or star whose published parameter sets are compared, by canonical name. */
  compare?: string;
}

/** Systems that show what the viewer handles. */
const EXAMPLES: Example[] = [
  { query: "TRAPPIST-1 e", shows: "A planet opens its star's system" },
  { query: "Kepler-90", shows: "Eight planets, as many as the Solar System" },
  { query: "55 Cnc", shows: "Orbits from 0.015 to 5.6 AU, on a log scale" },
  { query: "HD 80606", shows: "An orbit with eccentricity 0.93" },
  { query: "HR 8799", shows: "Four directly imaged giants" },
  { query: "Kepler-16", shows: "A planet orbiting two stars" },
  { query: "alf Cen", shows: "Two stars, no known planets" },
];

/** The system a visit without a query opens on. */
const DEFAULT_SYSTEM = "TRAPPIST-1";

/** A search value as a string: the router parses search values as JSON, so ?q=31 is a number. */
function searchString(raw: unknown) {
  return typeof raw === "string" ? raw.trim() : typeof raw === "number" ? String(raw) : "";
}

export const Route = createFileRoute("/apps/system")({
  validateSearch: (search: Record<string, unknown>): SystemSearch => {
    const q = searchString(search.q);
    const compare = searchString(search.compare);
    return { ...(q && { q }), ...(compare && { compare }) };
  },
  loaderDeps: ({ search }) => ({ q: search.q }),
  loader: ({ deps }) => viewSystem({ data: deps.q ?? DEFAULT_SYSTEM }),
  // Picking what to compare changes only `compare`, which the page reads; the system and
  // its parameter sets stay as loaded.
  shouldReload: false,
  head: ({ loaderData }) => {
    const body = loaderData?.system;
    const found = body && "data" in body ? body : null;
    const system = found
      ? (found.data.system?.object ?? found.data.stars[0]?.object ?? found.metadata.target)
          .canonical_name
      : null;
    // The default system's page is the app's own; any other is known by the system's name,
    // whichever of its stars or planets was asked for. `compare` only picks a table.
    const name = system !== DEFAULT_SYSTEM ? system : null;
    const planets = found ? planetCount(found) : 0;
    const one = planets === 1;
    return appHead("/apps/system", {
      // Titled for the searches "TRAPPIST-1 planets" and "TRAPPIST-1 orbits", the default
      // system's page too. The Sun's planets have no orbits drawn.
      title:
        system === "Sun"
          ? `The Solar System's ${counted(planets, "planet")} | Arcosmos`
          : system && planets > 0
            ? `${system} system: ${counted(planets, "planet")} and ${one ? "its orbit" : "their orbits"} | Arcosmos`
            : "Exoplanet system viewer | Arcosmos",
      description:
        system === "Sun"
          ? `The Sun's ${counted(planets, "planet")}, with their radii from the IAU's working group on cartographic coordinates.`
          : system && planets > 0
            ? `${one ? "The planet" : `The ${counted(planets, "planet")}`} of ${inProse(system)}, drawn on ${one ? "its orbit" : "their orbits"} from the NASA Exoplanet Archive, with every parameter set published for ${one ? "it" : "each"} side by side.${name ? "" : " Search any of the archive's 4,500 or so planetary systems."}`
            : "See any star's planets on their orbits, drawn from the NASA Exoplanet Archive, with every paper's parameter set side by side.",
      canonical: siteUrl("/apps/system", { q: name }),
      // A query that found nothing, and a system with no planets to draw: its stars are the
      // lookup's pages.
      noindex: system === null || planets === 0,
    });
  },
  component: SystemPage,
  errorComponent: SystemError,
});

function SystemPage() {
  const { q, compare } = Route.useSearch();
  const result = Route.useLoaderData();
  const navigate = Route.useNavigate();
  const pending = useRouterState({ select: (s) => s.status === "pending" });
  const query = q ?? DEFAULT_SYSTEM;
  const { origin, system, solutions } = result;

  if ("error" in system) {
    return (
      <PanelPage pending={pending} panel={<Panel q={q} pending={pending} />}>
        <QueryProblem
          query={query}
          origin={origin}
          error={system.error}
          calls={[{ label: "System", path: `/objects/${pathSegment(query)}/system`, body: system }]}
          to="/apps/system"
          examples={EXAMPLES}
        />
      </PanelPage>
    );
  }
  return (
    <SystemView
      q={q}
      query={query}
      origin={origin}
      body={system}
      solutions={solutions}
      compare={compare}
      onCompare={(name) =>
        void navigate({
          search: (prev) => ({ ...prev, compare: name }),
          replace: true,
          resetScroll: false,
        })
      }
      pending={pending}
      examples={EXAMPLES}
    />
  );
}

/** The panel on its own, at the top of the page, for a query that found no system. */
function Panel({ q, pending }: { q: string | undefined; pending: boolean }) {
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

function SystemError({ error }: ErrorComponentProps) {
  const { q } = Route.useSearch();
  console.error(error);
  return (
    <PanelPage pending={false} panel={<Panel q={q} pending={false} />}>
      <AppUnreachable app="system viewer" />
    </PanelPage>
  );
}
