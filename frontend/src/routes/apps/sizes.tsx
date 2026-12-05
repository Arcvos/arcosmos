import {
  createFileRoute,
  redirect,
  useRouterState,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { AppUnreachable } from "#/components/apps/AppLayout";
import { DEFAULT_PAIR, SIZE_EXAMPLES } from "#/components/apps/sizes/examples";
import { InlinePanel, SizesView } from "#/components/apps/sizes/SizesView";
import { PanelPage } from "#/components/apps/viewport/Viewport";
import { siteUrl } from "#/lib/site";
import { appHead } from "#/lib/structured-data";
import { compareSizes, findComparison } from "#/server/sizes";

interface SizesSearch {
  /** The first star or planet, drawn on the left. */
  a?: string;
  /** The second, drawn on the right. */
  b?: string;
}

/** A search value as a string: the router parses search values as JSON, so ?a=31 is a number. */
function searchString(raw: unknown) {
  return typeof raw === "string" ? raw.trim() : typeof raw === "number" ? String(raw) : "";
}

// The size comparison app. Without a query it is the app's own page, open on the Sun and
// Betelgeuse. Two queries that each name one object move (301) to their comparison's page
// (/compare/sun-vs-betelgeuse, routes/compare/$pair.tsx), so the search boxes, the swap button
// and old links all end there. A side that names none, or several, stays here to say why.
export const Route = createFileRoute("/apps/sizes")({
  validateSearch: (search: Record<string, unknown>): SizesSearch => {
    const a = searchString(search.a);
    const b = searchString(search.b);
    return { ...(a && { a }), ...(b && { b }) };
  },
  loaderDeps: ({ search }) => ({ a: search.a, b: search.b }),
  loader: async ({ deps }) => {
    if (!deps.a && !deps.b) return compareSizes({ data: DEFAULT_PAIR });
    const queries = { a: deps.a ?? DEFAULT_PAIR.a, b: deps.b ?? DEFAULT_PAIR.b };
    const found = await findComparison({ data: queries });
    if (found.key !== null) {
      throw redirect({ to: "/compare/$pair", params: { pair: found.key }, statusCode: 301 });
    }
    return found.comparison;
  },
  head: ({ match }) =>
    appHead("/apps/sizes", {
      title: "Star size comparison: any two stars or planets to scale | Arcosmos",
      description:
        "Compare the sizes of any two stars or planets side by side at their true scale: the Sun beside Betelgeuse, Earth beside Jupiter, a red dwarf beside a supergiant. Every radius is traced to the measurement it comes from.",
      canonical: siteUrl("/apps/sizes"),
      // A query stays here only when a side named nothing, or several things.
      noindex: Boolean(match.search.a || match.search.b),
    }),
  component: SizesPage,
  errorComponent: SizesError,
});

function SizesPage() {
  const search = Route.useSearch();
  const comparison = Route.useLoaderData();
  const pending = useRouterState({ select: (s) => s.status === "pending" });
  return (
    <SizesView
      a={search.a ?? DEFAULT_PAIR.a}
      b={search.b ?? DEFAULT_PAIR.b}
      comparison={comparison}
      pending={pending}
      examples={SIZE_EXAMPLES}
    />
  );
}

function SizesError({ error }: ErrorComponentProps) {
  const search = Route.useSearch();
  console.error(error);
  return (
    <PanelPage
      pending={false}
      panel={
        <InlinePanel
          a={search.a ?? DEFAULT_PAIR.a}
          b={search.b ?? DEFAULT_PAIR.b}
          pending={false}
        />
      }
    >
      <AppUnreachable app="size comparison" />
    </PanelPage>
  );
}
