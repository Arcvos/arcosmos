// An object's page, at /stars/$slug, /planets/$slug or /objects/$slug (lib/object-paths.ts):
// the object lookup app on one object. The three routes share everything here; the app's
// own route (/apps/lookup) shares the panel, the problems and the examples.

import { notFound, useRouterState, type NotFoundRouteProps } from "@tanstack/react-router";
import { pathSegment } from "#/components/apps/ApiCallsSheet";
import { AppUnreachable } from "#/components/apps/AppLayout";
import { lookupHead } from "#/components/apps/head-text";
import { QueryProblem } from "#/components/apps/QueryProblem";
import type { Example } from "#/components/apps/SearchForm";
import { PanelPage } from "#/components/apps/viewport/Viewport";
import { ViewportPanel } from "#/components/apps/viewport/ViewportPanel";
import { pathOf, type ObjectPath } from "#/lib/object-paths";
import { objectRedirect } from "#/lib/object-routes";
import { isComputedGaiaId, siteUrl } from "#/lib/site";
import { appHead } from "#/lib/structured-data";
import { viewObjectPage } from "#/server/objects";
import { ObjectView } from "./ObjectView";
import { summaryDescription, summaryOfObject } from "./summary";
import type { ObjectError } from "./types";

/** Queries that show what resolution handles: names, spellings, designations, planets. */
export const LOOKUP_EXAMPLES: Example[] = [
  { query: "Proxima Centauri", shows: "A star four catalogs describe" },
  { query: "alpha Cen A", shows: "Another spelling of alf Cen A" },
  { query: "Gaia DR3 5853498713190525696", shows: "A Gaia source id" },
  { query: "TRAPPIST-1", shows: "A star with seven planets" },
  { query: "HD 209458 b", shows: "An exoplanet" },
  { query: "M31", shows: "A galaxy, by its Messier number" },
  { query: "Pleiades", shows: "A cluster with thousands of members" },
  { query: "Fomalhaut b", shows: "A name two objects share" },
];

/** An object page's data, once the loader has sent any other key on to the object's own. */
export type ObjectPageData = Exclude<
  Awaited<ReturnType<typeof viewObjectPage>>,
  { moved: ObjectPath }
>;

/**
 * An object page's loader. A key that isn't the page's own redirects (301) to the one that
 * is, and one that names nothing is a 404, which shows what the lookup app would: the
 * suggestions for a misspelled name.
 */
export async function loadObjectPage(path: ObjectPath): Promise<ObjectPageData> {
  const page = await viewObjectPage({ data: path });
  if (page.moved) throw objectRedirect(page.moved);
  if ("error" in page.object && page.object.error.code === "not_found") {
    throw notFound({ data: page });
  }
  return page;
}

/** An object page's head: titled for what people ask of it, and known by its own path. */
export function objectPageHead(page: ObjectPageData | undefined, path: ObjectPath) {
  // A key that names nothing is a 404, which the router renders without loader data.
  if (!page) {
    return appHead("/apps/lookup", {
      title: "No such object | Arcosmos",
      description: "No star, planet or other object answers to this name.",
      noindex: true,
    });
  }
  const body = "data" in page.object ? page.object : null;
  const object = body?.data;
  if (!body || !object) {
    // Several objects, or an error: the panel says why, and it isn't a page to index.
    return appHead("/apps/lookup", {
      title: "Object lookup | Arcosmos",
      description: "No single object answers to this name.",
      noindex: true,
    });
  }
  const { title, description } = lookupHead(object.canonical_name, object.object_type);
  // The page's own summary describes it best: its distance, size and temperature in words.
  const related = page.related;
  const classifications =
    related && "data" in related.classifications ? related.classifications.data : [];
  const summary = summaryDescription(
    summaryOfObject(object, body.metadata.catalogs, classifications),
  );
  return appHead("/apps/lookup", {
    title: `${title} | Arcosmos`,
    description: summary ?? description,
    canonical: siteUrl(pathOf(path)),
    // A Gaia source with no row of its own: two billion pages with little to say.
    noindex: isComputedGaiaId(object.id),
  });
}

/** An object's page: the lookup on it, or why the key named no single object. */
export function ObjectPage({ page }: { page: ObjectPageData }) {
  // True while another object loads; this one stays up, dimmed, until it arrives.
  const pending = useRouterState({ select: (s) => s.status === "pending" });
  const { origin, query, object, related, key } = page;
  if ("error" in object || !related) {
    return "error" in object ? (
      <LookupProblem query={query} origin={origin} error={object} pending={pending} />
    ) : null;
  }
  return (
    <ObjectView
      // The search box shows the object's name, however the page was reached.
      q={object.data.canonical_name}
      query={query}
      origin={origin}
      body={object}
      related={related}
      objectKey={key}
      pending={pending}
      examples={LOOKUP_EXAMPLES}
    />
  );
}

/** A key that names nothing (a 404): what the lookup says of it, with any suggestions. */
export function ObjectNotFound({ data }: NotFoundRouteProps) {
  const page = data as ObjectPageData | undefined;
  if (!page || !("error" in page.object)) {
    return (
      <PanelPage pending={false} panel={<LookupPanel q={undefined} pending={false} />}>
        {null}
      </PanelPage>
    );
  }
  return (
    <LookupProblem query={page.query} origin={page.origin} error={page.object} pending={false} />
  );
}

/** What the lookup shows for a query that named no single object, under its search box. */
export function LookupProblem({
  query,
  q = query,
  origin,
  error,
  pending,
}: {
  /** The query sent. */
  query: string;
  /** The query as the reader wrote it, for the search box. */
  q?: string;
  origin: string;
  error: ObjectError;
  pending: boolean;
}) {
  return (
    <PanelPage pending={pending} panel={<LookupPanel q={q} pending={pending} />}>
      <QueryProblem
        query={query}
        origin={origin}
        error={error.error}
        calls={[{ label: "Object", path: `/objects/${pathSegment(query)}`, body: error }]}
        to="/apps/lookup"
        examples={LOOKUP_EXAMPLES}
      />
    </PanelPage>
  );
}

/** The panel on its own, at the top of the page, for a query that found no object. */
export function LookupPanel({ q, pending }: { q: string | undefined; pending: boolean }) {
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

/** The lookup when the API couldn't be reached. */
export function LookupUnreachable({ q }: { q?: string }) {
  return (
    <PanelPage pending={false} panel={<LookupPanel q={q} pending={false} />}>
      <AppUnreachable app="lookup" />
    </PanelPage>
  );
}
