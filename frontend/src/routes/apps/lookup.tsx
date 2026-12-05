import { createFileRoute, useRouterState, type ErrorComponentProps } from "@tanstack/react-router";
import { pathSegment } from "#/components/apps/ApiCallsSheet";
import { AppUnreachable } from "#/components/apps/AppLayout";
import { lookupHead } from "#/components/apps/head-text";
import { QueryProblem } from "#/components/apps/QueryProblem";
import type { Example } from "#/components/apps/SearchForm";
import { ObjectView } from "#/components/apps/lookup/ObjectView";
import { PanelPage } from "#/components/apps/viewport/Viewport";
import { ViewportPanel } from "#/components/apps/viewport/ViewportPanel";
import { isComputedGaiaId, siteUrl } from "#/lib/site";
import { appHead } from "#/lib/structured-data";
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

/** The object a visit without a query opens on. */
const DEFAULT_OBJECT = "Sun";

export const Route = createFileRoute("/apps/lookup")({
  validateSearch: (search: Record<string, unknown>): LookupSearch => {
    // The router parses search values as JSON, so ?q=31 arrives as a number.
    const raw = search.q;
    const q = typeof raw === "string" ? raw.trim() : typeof raw === "number" ? String(raw) : "";
    return q ? { q } : {};
  },
  loaderDeps: ({ search }) => ({ q: search.q }),
  loader: ({ deps }) => lookupObject({ data: deps.q ?? DEFAULT_OBJECT }),
  head: ({ loaderData }) => {
    const body = loaderData?.object;
    const object = body && "data" in body ? body.data : null;
    // The default object's page is the app's own; any other is known by its canonical name,
    // however it was asked for (another name, a designation, its id).
    const name = object && object.canonical_name !== DEFAULT_OBJECT ? object.canonical_name : null;
    // A result is titled for what people ask of it ("Betelgeuse size"); the app's own page,
    // for finding any object.
    const result = name ? lookupHead(name, object?.object_type ?? null) : null;
    return appHead("/apps/lookup", {
      title: result
        ? `${result.title} | Arcosmos`
        : "Star lookup: find any star, exoplanet or galaxy | Arcosmos",
      description:
        result?.description ??
        "Look up any star, exoplanet or galaxy by name or catalog number (HD, HIP, Gaia) and see its size, distance and temperature, with what SIMBAD, Gaia and the NASA Exoplanet Archive each say about it.",
      canonical: siteUrl("/apps/lookup", { q: name }),
      // A query that found nothing (or several things), and a Gaia source with no row of its
      // own, stay out of search.
      noindex: !object || isComputedGaiaId(object.id),
    });
  },
  component: LookupPage,
  errorComponent: LookupError,
});

function LookupPage() {
  const { q } = Route.useSearch();
  const result = Route.useLoaderData();
  // True while a new query loads; the previous result stays up, dimmed, until it arrives.
  const pending = useRouterState({ select: (s) => s.status === "pending" });
  const query = q ?? DEFAULT_OBJECT;
  const { origin, object, related } = result;

  if ("error" in object || !related) {
    return (
      <PanelPage pending={pending} panel={<Panel q={q} pending={pending} />}>
        {"error" in object && (
          <QueryProblem
            query={query}
            origin={origin}
            error={object.error}
            calls={[{ label: "Object", path: `/objects/${pathSegment(query)}`, body: object }]}
            to="/apps/lookup"
            examples={EXAMPLES}
          />
        )}
      </PanelPage>
    );
  }
  return (
    <ObjectView
      q={q}
      query={query}
      origin={origin}
      body={object}
      related={related}
      pending={pending}
      examples={EXAMPLES}
    />
  );
}

/** The panel on its own, at the top of the page, for a query that found no object. */
function Panel({ q, pending }: { q: string | undefined; pending: boolean }) {
  return (
    <ViewportPanel
      inline
      to="/apps/lookup"
      q={q}
      pending={pending}
      placeholder="Name, designation or Gaia/HIP ID"
      searchLabel="Object name or identifier"
      submitLabel="Look up"
      header={null}
    />
  );
}

function LookupError({ error }: ErrorComponentProps) {
  const { q } = Route.useSearch();
  console.error(error);
  return (
    <PanelPage pending={false} panel={<Panel q={q} pending={false} />}>
      <AppUnreachable app="lookup" />
    </PanelPage>
  );
}
