import {
  createFileRoute,
  redirect,
  useRouterState,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { AppUnreachable } from "#/components/apps/AppLayout";
import { DEFAULT_PAIR, SIZE_EXAMPLES, SIZES_HOME } from "#/components/apps/sizes/examples";
import { InlinePanel, SizesView } from "#/components/apps/sizes/SizesView";
import { PanelPage } from "#/components/apps/viewport/Viewport";
import { appHead } from "#/lib/structured-data";
import { findComparison } from "#/server/sizes";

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

// The size comparison app's search. It has no page of its own: without a query it moves (301)
// to the pair it opens on (/compare/sun-vs-betelgeuse, SIZES_HOME), so the app and that pair
// share one address and searching the pair again stays put. Two queries that each name one
// object move (301) to their comparison's page (routes/compare/$pair.tsx), so the search
// boxes, the swap button and old links all end there. A side that names none, or several,
// stays here to say why.
export const Route = createFileRoute("/apps/sizes")({
  validateSearch: (search: Record<string, unknown>): SizesSearch => {
    const a = searchString(search.a);
    const b = searchString(search.b);
    return { ...(a && { a }), ...(b && { b }) };
  },
  loaderDeps: ({ search }) => ({ a: search.a, b: search.b }),
  loader: async ({ deps }) => {
    if (!deps.a && !deps.b) throw redirect({ ...SIZES_HOME, statusCode: 301 });
    const queries = { a: deps.a ?? DEFAULT_PAIR.a, b: deps.b ?? DEFAULT_PAIR.b };
    const found = await findComparison({ data: queries });
    if (found.key !== null) {
      throw redirect({ to: "/compare/$pair", params: { pair: found.key }, statusCode: 301 });
    }
    return found.comparison;
  },
  // Only a query that named nothing, or several things, is shown here: not a page to index.
  head: () =>
    appHead("/apps/sizes", {
      title: "Star size comparison: any two stars or planets to scale | Arcosmos",
      description:
        "Compare the sizes of any two stars or planets side by side at their true scale: the Sun beside Betelgeuse, Earth beside Jupiter, a red dwarf beside a supergiant. Every radius is traced to the measurement it comes from.",
      noindex: true,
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
