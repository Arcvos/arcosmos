import {
  createFileRoute,
  notFound,
  redirect,
  useRouterState,
  type ErrorComponentProps,
  type NotFoundRouteProps,
} from "@tanstack/react-router";
import { AppUnreachable } from "#/components/apps/AppLayout";
import { inProse } from "#/components/apps/head-text";
import { DEFAULT_PAIR, SIZE_EXAMPLES, SIZES_HOME } from "#/components/apps/sizes/examples";
import {
  InlinePanel,
  SizesView,
  drawnPair,
  type Comparison,
} from "#/components/apps/sizes/SizesView";
import { PanelPage } from "#/components/apps/viewport/Viewport";
import { canonicalPairKey } from "#/lib/object-paths";
import { comparisonImage } from "#/lib/share-images";
import { siteUrl } from "#/lib/site";
import { appHead, licensedImage } from "#/lib/structured-data";
import { notableComparisons } from "#/server/comparisons";
import { viewComparison } from "#/server/sizes";

// A size comparison's page, /compare/sun-vs-betelgeuse: the size comparison app on two
// objects, each side keyed as its object's page is (lib/object-paths.ts). Any other key for
// the same pair (another name, an id) moves here with a 301, and a side that names nothing
// is a 404 showing why. Either order is a page, as the reader chose which side is which; the
// canonical address puts the smaller body first. The pair the app opens on
// (/compare/sun-vs-betelgeuse, SIZES_HOME) is the app's own page as well.

type ComparePageData = Extract<Awaited<ReturnType<typeof viewComparison>>, { kind: "page" }>;

export const Route = createFileRoute("/compare/$pair")({
  loader: async ({ params }) => {
    // The other comparisons it links to, asked for alongside: kept for an hour in the isolate.
    const [page, notable] = await Promise.all([
      viewComparison({ data: params.pair }),
      notableComparisons(),
    ]);
    if (page.kind === "invalid") throw notFound();
    if (page.kind === "moved") {
      throw redirect({ to: "/compare/$pair", params: { pair: page.moved }, statusCode: 301 });
    }
    const unknown = page.comparison.stars.some(
      (side) => "error" in side.object && side.object.error.code === "not_found",
    );
    if (unknown) throw notFound({ data: page });
    return { ...page, notable };
  },
  head: ({ loaderData }) => {
    const pair = loaderData ? drawnPair(loaderData.comparison) : null;
    if (!loaderData || !pair) {
      // A side that can't be drawn: the page says why, and it isn't one to index.
      return appHead("/apps/sizes", {
        title: "Size comparison | Arcosmos",
        description: "These two can't be compared by size.",
        noindex: true,
      });
    }
    const [larger, smaller] = pair.bySize;
    const [first, second] = loaderData.comparison.stars.map((side) =>
      "data" in side.object ? side.object.data.id : null,
    );
    const key = canonicalPairKey(loaderData.keys, pair.radii);
    // The pair the app opens on: its page is the app's own too, so it names the app's search
    // as well, and appHead describes it as the app.
    const home = key === SIZES_HOME.params.pair;
    // How many times as wide, in the title too: a result that answers the search at a glance.
    const wider = pair.times ? `${pair.times} times wider` : null;
    const versus = `${pair.names[0]} vs ${pair.names[1]}`;
    const volume = pair.article?.volume ? ` ${pair.article.volume}` : "";
    // The pair's own picture, where it says what the page says; else the app's.
    const image = comparisonImage(key, pair.sentence);
    const canonical = siteUrl(`/compare/${key}`);
    return appHead("/apps/sizes", {
      ...(image && { image, structuredData: [licensedImage(image, canonical)] }),
      title: home
        ? `${versus}: star size comparison${wider ? `, ${wider}` : ""} | Arcosmos`
        : `${versus} size comparison${wider ? `: ${wider}` : ""} | Arcosmos`,
      // The search a pair's page answers: "how big is Betelgeuse compared to the Sun".
      description: `How big is ${inProse(larger)} compared to ${inProse(smaller)}? ${pair.sentence}${volume} See the two side by side at their true relative size${home ? ", or any other two stars or planets" : ""}, each radius traced to its measurement.`,
      canonical,
      // An object beside itself says nothing a search would want.
      noindex: first === second,
    });
  },
  component: ComparePage,
  notFoundComponent: CompareNotFound,
  errorComponent: CompareError,
});

/** What each side's search box shows: its object's name, or the query that found none. */
function sideNames(comparison: Comparison): [string, string] {
  const [a, b] = comparison.stars.map((side) =>
    "data" in side.object ? side.object.data.canonical_name : side.query,
  );
  return [a, b];
}

/** The pair's own picture, by its canonical key, where it's up to date (lib/share-images.ts). */
function imageOf(page: Pick<ComparePageData, "comparison" | "keys">) {
  const pair = drawnPair(page.comparison);
  return pair ? comparisonImage(canonicalPairKey(page.keys, pair.radii), pair.sentence) : null;
}

function ComparePage() {
  const page = Route.useLoaderData();
  const { comparison, notable } = page;
  // True while another pair loads; this one stays up, dimmed, until it arrives.
  const pending = useRouterState({ select: (s) => s.status === "pending" });
  const [a, b] = sideNames(comparison);
  return (
    <SizesView
      a={a}
      b={b}
      comparison={comparison}
      pending={pending}
      examples={SIZE_EXAMPLES}
      notable={notable}
      image={imageOf(page)}
    />
  );
}

/** A side that names nothing (a 404): the comparison's account of it, with suggestions. */
function CompareNotFound({ data }: NotFoundRouteProps) {
  const page = data as ComparePageData | undefined;
  if (!page) {
    return (
      <PanelPage
        pending={false}
        panel={<InlinePanel a={DEFAULT_PAIR.a} b={DEFAULT_PAIR.b} pending={false} />}
      >
        {null}
      </PanelPage>
    );
  }
  const [a, b] = sideNames(page.comparison);
  return <SizesView a={a} b={b} comparison={page.comparison} pending={false} />;
}

function CompareError({ error }: ErrorComponentProps) {
  console.error(error);
  return (
    <PanelPage
      pending={false}
      panel={<InlinePanel a={DEFAULT_PAIR.a} b={DEFAULT_PAIR.b} pending={false} />}
    >
      <AppUnreachable app="size comparison" />
    </PanelPage>
  );
}
