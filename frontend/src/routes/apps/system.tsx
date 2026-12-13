import { createFileRoute, useRouterState, type ErrorComponentProps } from "@tanstack/react-router";
import {
  DEFAULT_SYSTEM,
  SYSTEM_EXAMPLES,
  SystemProblem,
  SystemUnreachable,
  systemRedirect,
} from "#/components/apps/system/SystemPage";
import { SystemView } from "#/components/apps/system/SystemView";
import { withZoneView, zoneViewOf, type ZoneView } from "#/components/apps/system/search";
import { siteUrl } from "#/lib/site";
import { appHead } from "#/lib/structured-data";
import { findSystemPage, viewSystem } from "#/server/system";

interface SystemSearch extends ZoneView {
  q?: string;
  /** The planet or star whose published parameter sets are compared, by canonical name. */
  compare?: string;
}

/** A search value as a string: the router parses search values as JSON, so ?q=31 is a number. */
function searchString(raw: unknown) {
  return typeof raw === "string" ? raw.trim() : typeof raw === "number" ? String(raw) : "";
}

// The system viewer app. Without a query it is the app's own page, open on TRAPPIST-1. A query
// that names one object moves (301) to its system's page (/systems/trappist-1,
// routes/systems/$slug.tsx), keeping what is compared, or comparing the planet it named. A
// query that names none, or several, stays here to say why.
export const Route = createFileRoute("/apps/system")({
  validateSearch: (search: Record<string, unknown>): SystemSearch => {
    const q = searchString(search.q);
    const compare = searchString(search.compare);
    return { ...(q && { q }), ...(compare && { compare }), ...zoneViewOf(search) };
  },
  loaderDeps: ({ search }) => ({ q: search.q }),
  loader: async ({ deps, location }) => {
    if (!deps.q) return viewSystem({ data: DEFAULT_SYSTEM });
    const found = await findSystemPage({ data: deps.q });
    if (found.kind === "found") {
      const { compare, ...view } = location.search as SystemSearch;
      throw systemRedirect(found.key, compare ?? found.planet, view);
    }
    return found.view;
  },
  // Picking what to compare on the app's own page changes only `compare`, which the page
  // reads; the system and its parameter sets stay as loaded.
  shouldReload: false,
  head: ({ match }) =>
    appHead("/apps/system", {
      title: "Exoplanet system viewer: any star's planets on their orbits | Arcosmos",
      description:
        "See any star's planets on their orbits, drawn from the NASA Exoplanet Archive, with every paper's parameter set side by side. Search any of the archive's 4,500 or so planetary systems.",
      canonical: siteUrl("/apps/system"),
      // A query stays here only when it named nothing, or several things.
      noindex: match.search.q !== undefined,
    }),
  component: SystemAppPage,
  errorComponent: SystemError,
});

function SystemAppPage() {
  const search = Route.useSearch();
  const { q, compare } = search;
  const view = Route.useLoaderData();
  const navigate = Route.useNavigate();
  const pending = useRouterState({ select: (s) => s.status === "pending" });
  const query = q ?? DEFAULT_SYSTEM;
  const { origin, system, solutions } = view;

  if ("error" in system) {
    return <SystemProblem query={query} q={q} view={view} pending={pending} />;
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
      examples={SYSTEM_EXAMPLES}
      zoneView={search}
      onZoneView={(view) =>
        void navigate({
          search: (prev) => withZoneView(prev, view),
          replace: true,
          resetScroll: false,
        })
      }
    />
  );
}

function SystemError({ error }: ErrorComponentProps) {
  const { q } = Route.useSearch();
  console.error(error);
  return <SystemUnreachable q={q} />;
}
