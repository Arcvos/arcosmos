import {
  createFileRoute,
  notFound,
  useRouterState,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import {
  SYSTEM_EXAMPLES,
  SystemNotFound,
  SystemProblem,
  SystemUnreachable,
  systemPageHead,
  systemRedirect,
} from "#/components/apps/system/SystemPage";
import { SystemView } from "#/components/apps/system/SystemView";
import { withZoneView, zoneViewOf, type ZoneView } from "#/components/apps/system/search";
import { viewSystemPage } from "#/server/system";

interface SystemSearch extends ZoneView {
  /** The planet or star whose published parameter sets are compared, by canonical name. */
  compare?: string;
}

// A planetary system's page, by its root's slug or id (/systems/trappist-1): the system of
// the system object, else of its star (server/system.ts). A key that names one of its planets
// or stars, or an id where the name would do, moves here with a 301; one that names nothing is
// a 404 showing why.
export const Route = createFileRoute("/systems/$slug")({
  validateSearch: (search: Record<string, unknown>): SystemSearch => {
    const compare = typeof search.compare === "string" ? search.compare.trim() : "";
    return { ...(compare ? { compare } : {}), ...zoneViewOf(search) };
  },
  loader: async ({ params, location }) => {
    const page = await viewSystemPage({ data: params.slug });
    if (page.kind === "moved") {
      const { compare, ...view } = location.search as SystemSearch;
      throw systemRedirect(page.key, compare ?? page.planet, view);
    }
    const system = page.view.system;
    if ("error" in system && system.error.code === "not_found") throw notFound({ data: page });
    return page;
  },
  // Picking what to compare changes only `compare`, which the page reads; the system and
  // its parameter sets stay as loaded.
  shouldReload: false,
  head: ({ loaderData, params }) => systemPageHead(loaderData, params.slug),
  component: SystemPage,
  notFoundComponent: SystemNotFound,
  errorComponent: SystemError,
});

function SystemPage() {
  const search = Route.useSearch();
  const { compare } = search;
  const { query, view } = Route.useLoaderData();
  const navigate = Route.useNavigate();
  // True while another system loads; this one stays up, dimmed, until it arrives.
  const pending = useRouterState({ select: (s) => s.status === "pending" });
  const { origin, system, solutions } = view;
  if ("error" in system) return <SystemProblem query={query} view={view} pending={pending} />;
  const { data, metadata } = system;
  const root = data.system?.object ?? data.stars[0]?.object ?? metadata.target;
  return (
    <SystemView
      // The search box shows the system's name, however the page was reached.
      q={root.canonical_name}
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
  console.error(error);
  return <SystemUnreachable />;
}
