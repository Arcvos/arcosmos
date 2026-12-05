import { createFileRoute, useRouterState, type ErrorComponentProps } from "@tanstack/react-router";
import { AppUnreachable } from "#/components/apps/AppLayout";
import {
  InlinePanel,
  SizesView,
  drawnPair,
  type PairExample,
} from "#/components/apps/sizes/SizesView";
import { PanelPage } from "#/components/apps/viewport/Viewport";
import { pageHead, siteUrl } from "#/lib/site";
import { compareSizes } from "#/server/sizes";

interface SizesSearch {
  /** The first star or planet, drawn on the left. */
  a?: string;
  /** The second, drawn on the right. */
  b?: string;
}

/** Pairs that show what the comparison does, from a few times to thousands of times. */
const EXAMPLES: PairExample[] = [
  { a: "Proxima Centauri", b: "Sun", shows: "A red dwarf, about a seventh of the Sun" },
  { a: "Sun", b: "Sirius", shows: "The brightest star in the night sky" },
  { a: "Sun", b: "Aldebaran", shows: "A red giant" },
  { a: "Rigel", b: "Betelgeuse", shows: "Orion's two brightest stars" },
  { a: "Proxima Centauri", b: "Antares", shows: "Thousands of times wider" },
  { a: "Earth", b: "Sun", shows: "The Sun is about 109 Earths wide" },
  { a: "Jupiter", b: "TRAPPIST-1", shows: "A star hardly wider than Jupiter" },
  { a: "TRAPPIST-1 e", b: "Earth", shows: "An Earth-sized planet of another star" },
  { a: "HAT-P-67 b", b: "Proxima Centauri", shows: "A planet wider than a star" },
  { a: "Kepler-37 b", b: "TRAPPIST-1 e", shows: "A planet a little larger than the Moon" },
];

/** The pair a visit without a query opens on. */
const DEFAULT = { a: "Sun", b: "Betelgeuse" };

/** A search value as a string: the router parses search values as JSON, so ?a=31 is a number. */
function searchString(raw: unknown) {
  return typeof raw === "string" ? raw.trim() : typeof raw === "number" ? String(raw) : "";
}

export const Route = createFileRoute("/apps/sizes")({
  validateSearch: (search: Record<string, unknown>): SizesSearch => {
    const a = searchString(search.a);
    const b = searchString(search.b);
    return { ...(a && { a }), ...(b && { b }) };
  },
  loaderDeps: ({ search }) => ({ a: search.a ?? DEFAULT.a, b: search.b ?? DEFAULT.b }),
  loader: ({ deps }) => compareSizes({ data: deps }),
  head: ({ loaderData, match }) => {
    const names = loaderData?.stars.map((s) =>
      "data" in s.object ? s.object.data.canonical_name : s.query,
    );
    const chosen = (match.search.a || match.search.b) && names;
    // Both bodies drawn, by their canonical names; the default pair's page is the app's own.
    const pair = loaderData ? drawnPair(loaderData) : null;
    const own = pair && pair[0] === DEFAULT.a && pair[1] === DEFAULT.b;
    return pageHead({
      title: chosen
        ? `${chosen[0]} vs ${chosen[1]} | Size comparison | Arcosmos`
        : "Size comparison | Arcosmos",
      description: chosen
        ? `${chosen[0]} and ${chosen[1]} side by side at their true relative size, from measured angular diameters and published radii.`
        : "Put any two stars or planets side by side at their true relative size, from the Sun next to a red supergiant to an Earth-sized planet beside its star, with every radius traced to its source.",
      canonical: siteUrl("/apps/sizes", pair && !own ? { a: pair[0], b: pair[1] } : {}),
      // A side that couldn't be drawn makes the page what went wrong.
      noindex: !pair,
    });
  },
  component: SizesPage,
  errorComponent: SizesError,
});

function SizesPage() {
  const search = Route.useSearch();
  const comparison = Route.useLoaderData();
  const pending = useRouterState({ select: (s) => s.status === "pending" });
  return (
    <SizesView
      a={search.a ?? DEFAULT.a}
      b={search.b ?? DEFAULT.b}
      comparison={comparison}
      pending={pending}
      examples={EXAMPLES}
    />
  );
}

function SizesError({ error }: ErrorComponentProps) {
  const search = Route.useSearch();
  console.error(error);
  return (
    <PanelPage
      pending={false}
      panel={<InlinePanel a={search.a ?? DEFAULT.a} b={search.b ?? DEFAULT.b} pending={false} />}
    >
      <AppUnreachable app="size comparison" />
    </PanelPage>
  );
}
