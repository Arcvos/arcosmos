import { createFileRoute, useRouterState, type ErrorComponentProps } from "@tanstack/react-router";
import {
  LOOKUP_EXAMPLES,
  LookupProblem,
  LookupUnreachable,
} from "#/components/apps/lookup/ObjectPage";
import { ObjectView } from "#/components/apps/lookup/ObjectView";
import { objectRedirect } from "#/lib/object-routes";
import { siteUrl } from "#/lib/site";
import { appHead } from "#/lib/structured-data";
import { findObjectPage, lookupObject } from "#/server/objects";

interface LookupSearch {
  q?: string;
}

/** The object a visit without a query opens on. */
const DEFAULT_OBJECT = "Sun";

// The object lookup app. Without a query it is the app's own page, open on the Sun. A query
// that names one object moves (301) to that object's page (/stars/betelgeuse, see
// components/apps/lookup/ObjectPage.tsx), so the search box, old links and links by id all
// end there. A query that names none, or several, stays here to say why.
export const Route = createFileRoute("/apps/lookup")({
  validateSearch: (search: Record<string, unknown>): LookupSearch => {
    // The router parses search values as JSON, so ?q=31 arrives as a number.
    const raw = search.q;
    const q = typeof raw === "string" ? raw.trim() : typeof raw === "number" ? String(raw) : "";
    return q ? { q } : {};
  },
  loaderDeps: ({ search }) => ({ q: search.q }),
  loader: async ({ deps }) => {
    if (!deps.q) return lookupObject({ data: DEFAULT_OBJECT });
    const found = await findObjectPage({ data: deps.q });
    if (found.path) throw objectRedirect(found.path);
    return found;
  },
  head: ({ loaderData }) =>
    appHead("/apps/lookup", {
      title: "Star lookup: find any star, exoplanet or galaxy | Arcosmos",
      description:
        "Look up any star, exoplanet or galaxy by name or catalog number (HD, HIP, Gaia) and see its size, distance and temperature, with what SIMBAD, Gaia and the NASA Exoplanet Archive each say about it.",
      canonical: siteUrl("/apps/lookup"),
      // A query that found nothing, or several things, stays out of search.
      noindex: !loaderData?.related,
    }),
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
    return "error" in object ? (
      <LookupProblem query={query} origin={origin} error={object} pending={pending} />
    ) : null;
  }
  return (
    <ObjectView
      q={q}
      query={query}
      origin={origin}
      body={object}
      related={related}
      pending={pending}
      examples={LOOKUP_EXAMPLES}
    />
  );
}

function LookupError({ error }: ErrorComponentProps) {
  const { q } = Route.useSearch();
  console.error(error);
  return <LookupUnreachable q={q} />;
}
