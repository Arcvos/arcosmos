import { createFileRoute, useRouterState, type ErrorComponentProps } from "@tanstack/react-router";
import { LibraryIcon, OrbitIcon, SparklesIcon } from "lucide-react";
import { pathSegment } from "#/components/apps/ApiCallsSheet";
import { AppLayout, AppUnreachable, FeatureCards, type Feature } from "#/components/apps/AppLayout";
import { QueryProblem } from "#/components/apps/QueryProblem";
import type { Example } from "#/components/apps/SearchForm";
import { SystemView } from "#/components/apps/system/SystemView";
import type { SystemResult } from "#/components/apps/system/types";
import { viewSystem } from "#/server/system";

interface SystemSearch {
  q?: string;
  /** The planet or star whose published parameter sets are compared, by canonical name. */
  compare?: string;
}

/** Systems that show what the viewer handles. */
const EXAMPLES: Example[] = [
  { query: "TRAPPIST-1", shows: "Seven Earth-sized planets" },
  { query: "TRAPPIST-1 e", shows: "A planet opens its star's system" },
  { query: "Kepler-90", shows: "Eight planets, as many as the Solar System" },
  { query: "55 Cnc", shows: "Orbits from 0.015 to 5.6 AU, on a log scale" },
  { query: "HD 80606", shows: "An orbit with eccentricity 0.93" },
  { query: "HR 8799", shows: "Four directly imaged giants" },
  { query: "Kepler-16", shows: "A planet orbiting two stars" },
  { query: "alf Cen", shows: "Two stars, no known planets" },
];

const FEATURES: Feature[] = [
  {
    icon: OrbitIcon,
    title: "One call, the whole system",
    text: "Ask for any star or planet. /system returns its stars from SIMBAD's hierarchy and its planets from the NASA Exoplanet Archive.",
  },
  {
    icon: LibraryIcon,
    title: "Every paper's values",
    text: "Each planet's published parameter sets sit side by side, with their uncertainties, so you can see where papers agree and where they don't.",
  },
  {
    icon: SparklesIcon,
    title: "Drawn from what's published",
    text: "Orbit sizes, shapes, planet sizes and speeds come from published values. What isn't published is labeled as illustrative.",
  },
];

/** A search value as a string: the router parses search values as JSON, so ?q=31 is a number. */
function searchString(raw: unknown) {
  return typeof raw === "string" ? raw.trim() : typeof raw === "number" ? String(raw) : "";
}

export const Route = createFileRoute("/apps/system")({
  validateSearch: (search: Record<string, unknown>): SystemSearch => {
    const q = searchString(search.q);
    const compare = searchString(search.compare);
    return { ...(q && { q }), ...(q && compare && { compare }) };
  },
  loaderDeps: ({ search }) => ({ q: search.q }),
  loader: ({ deps }) => (deps.q ? viewSystem({ data: deps.q }) : null),
  // Picking what to compare changes only `compare`, which the page reads; the system and
  // its parameter sets stay as loaded.
  shouldReload: false,
  head: ({ loaderData }) => {
    const body = loaderData?.system;
    const name =
      body && "data" in body
        ? (body.data.system?.object ?? body.data.stars[0]?.object ?? body.metadata.target)
            .canonical_name
        : null;
    return {
      meta: [
        { title: name ? `${name} | System viewer | Arcosmos` : "System viewer | Arcosmos" },
        {
          name: "description",
          content: name
            ? `The ${name} system in Arcosmos: its stars, its planets' orbits, and every parameter set published for them.`
            : "See any star's planets and companions, drawn from published orbits, with every paper's parameter set side by side.",
        },
      ],
    };
  },
  component: SystemPage,
  errorComponent: SystemError,
});

function SystemLayout({
  query,
  pending,
  children,
}: {
  query: string | undefined;
  pending: boolean;
  children: React.ReactNode;
}) {
  return (
    <AppLayout
      to="/apps/system"
      title="System Viewer"
      intro="Name a star or planet. Arcosmos returns its whole system in one call, draws the orbits from published values, and lines up every paper's parameters for each planet."
      query={query}
      pending={pending}
      placeholder="A star or planet, such as TRAPPIST-1"
      submitLabel="View system"
      examples={EXAMPLES}
    >
      {children}
    </AppLayout>
  );
}

function SystemPage() {
  const { q, compare } = Route.useSearch();
  const result = Route.useLoaderData();
  const navigate = Route.useNavigate();
  const pending = useRouterState({ select: (s) => s.status === "pending" });

  return (
    <SystemLayout query={q} pending={pending}>
      {q && result ? (
        <Result
          query={q}
          result={result}
          compare={compare}
          onCompare={(name) =>
            void navigate({
              search: (prev) => ({ ...prev, compare: name }),
              replace: true,
              resetScroll: false,
            })
          }
        />
      ) : (
        <FeatureCards features={FEATURES} />
      )}
    </SystemLayout>
  );
}

function Result({
  query,
  result,
  compare,
  onCompare,
}: {
  query: string;
  result: SystemResult;
  compare: string | undefined;
  onCompare: (name: string) => void;
}) {
  const { origin, system, solutions } = result;
  if ("error" in system) {
    return (
      <QueryProblem
        query={query}
        origin={origin}
        error={system.error}
        calls={[{ label: "System", path: `/objects/${pathSegment(query)}/system`, body: system }]}
        to="/apps/system"
        examples={EXAMPLES}
      />
    );
  }
  return (
    <SystemView
      query={query}
      origin={origin}
      body={system}
      solutions={solutions}
      compare={compare}
      onCompare={onCompare}
    />
  );
}

function SystemError({ error }: ErrorComponentProps) {
  const { q } = Route.useSearch();
  console.error(error);
  return (
    <SystemLayout query={q} pending={false}>
      <AppUnreachable app="system viewer" />
    </SystemLayout>
  );
}
