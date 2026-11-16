import { createFileRoute, useRouterState, type ErrorComponentProps } from "@tanstack/react-router";
import { BookMarkedIcon, LayersIcon, SplitIcon } from "lucide-react";
import { pathSegment } from "#/components/apps/ApiCallsSheet";
import { AppLayout, AppUnreachable, FeatureCards, type Feature } from "#/components/apps/AppLayout";
import { QueryProblem } from "#/components/apps/QueryProblem";
import type { Example } from "#/components/apps/SearchForm";
import { ObjectView } from "#/components/apps/lookup/ObjectView";
import type { Lookup } from "#/components/apps/lookup/types";
import { lookupObject } from "#/server/objects";

interface LookupSearch {
  q?: string;
}

/** Queries that show what resolution handles: names, spellings, designations, planets. */
const EXAMPLES: Example[] = [
  { query: "Proxima Centauri", shows: "A star four catalogs describe" },
  { query: "alpha Cen A", shows: "Another spelling of alf Cen A" },
  { query: "Gaia DR3 5853498713190525696", shows: "A Gaia source id" },
  { query: "TRAPPIST-1", shows: "A star with seven planets" },
  { query: "HD 209458 b", shows: "An exoplanet" },
  { query: "M31", shows: "A galaxy, by its Messier number" },
  { query: "Pleiades", shows: "A cluster with thousands of members" },
  { query: "Fomalhaut b", shows: "A name two objects share" },
];

const FEATURES: Feature[] = [
  {
    icon: SplitIcon,
    title: "Any name, one object",
    text: "Common names, Bayer letters, HD, HIP, 2MASS and Gaia designations, and their spelling variants all resolve to the same object.",
  },
  {
    icon: LayersIcon,
    title: "Every catalog side by side",
    text: "Each catalog's value is shown as published, with its own uncertainty. Nothing is averaged, rounded or converted.",
  },
  {
    icon: BookMarkedIcon,
    title: "Traced to the source",
    text: "Every value names its catalog, release and paper, and each catalog comes with its license and citation.",
  },
];

export const Route = createFileRoute("/apps/lookup")({
  validateSearch: (search: Record<string, unknown>): LookupSearch => {
    // The router parses search values as JSON, so ?q=31 arrives as a number.
    const raw = search.q;
    const q = typeof raw === "string" ? raw.trim() : typeof raw === "number" ? String(raw) : "";
    return q ? { q } : {};
  },
  loaderDeps: ({ search }) => ({ q: search.q }),
  loader: ({ deps }) => (deps.q ? lookupObject({ data: deps.q }) : null),
  head: ({ loaderData }) => {
    const body = loaderData?.object;
    const name = body && "data" in body ? body.data.canonical_name : null;
    return {
      meta: [
        { title: name ? `${name} | Object lookup | Arcosmos` : "Object lookup | Arcosmos" },
        {
          name: "description",
          content: name
            ? `${name} in Arcosmos: every identifier, measurement and classification the hosted catalogs publish for it, each traced to its source.`
            : "Look up any star, exoplanet or galaxy by name or catalog designation, and see what SIMBAD, the NASA Exoplanet Archive and the nearby-star catalogs each say about it.",
        },
      ],
    };
  },
  component: LookupPage,
  errorComponent: LookupError,
});

function LookupLayout({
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
      to="/apps/lookup"
      title="Object Lookup"
      intro="Type any name or catalog designation. Arcosmos resolves it to one object, then shows what SIMBAD, the NASA Exoplanet Archive and the nearby-star catalogs each publish about it."
      query={query}
      pending={pending}
      placeholder="A name, designation or Gaia source id"
      submitLabel="Look up"
      examples={EXAMPLES}
    >
      {children}
    </AppLayout>
  );
}

function LookupPage() {
  const { q } = Route.useSearch();
  const result = Route.useLoaderData();
  // True while a new query loads; the previous result stays up, dimmed, until it arrives.
  const pending = useRouterState({ select: (s) => s.status === "pending" });

  return (
    <LookupLayout query={q} pending={pending}>
      {q && result ? <Result query={q} result={result} /> : <FeatureCards features={FEATURES} />}
    </LookupLayout>
  );
}

function Result({ query, result }: { query: string; result: Lookup }) {
  const { origin, object, related } = result;
  if ("error" in object) {
    return (
      <QueryProblem
        query={query}
        origin={origin}
        error={object.error}
        calls={[{ label: "Object", path: `/objects/${pathSegment(query)}`, body: object }]}
        to="/apps/lookup"
        examples={EXAMPLES}
      />
    );
  }
  if (!related) return null;
  return <ObjectView query={query} origin={origin} body={object} related={related} />;
}

function LookupError({ error }: ErrorComponentProps) {
  const { q } = Route.useSearch();
  console.error(error);
  return (
    <LookupLayout query={q} pending={false}>
      <AppUnreachable app="lookup" />
    </LookupLayout>
  );
}
