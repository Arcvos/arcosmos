import { Link, createFileRoute } from "@tanstack/react-router";
import { cn } from "cn";
import { pairOfPath } from "#/components/apps/sizes/related";
import { ContentPage, PageHeading, PageSection } from "#/components/layout/ContentPage";
import { ListNotes, ListUnreachable } from "#/components/lists/ListParts";
import { listGraph } from "#/components/lists/lists";
import { SHARE_IMAGES } from "#/lib/share-images";
import { pageHead, siteUrl } from "#/lib/site";
import { notableComparisons } from "#/server/comparisons";
import { LINK } from "#/components/ui/looks";

const TITLE = "Star size comparisons";

// Every notable size comparison (lib/notable-objects.ts), in groups, each linking to its page
// (/compare/sun-vs-antares) by its own address. A comparison's page links back here.
export const Route = createFileRoute("/compare/")({
  loader: () => notableComparisons(),
  head: () =>
    pageHead({
      title: `${TITLE}: the Sun beside Betelgeuse, Antares, UY Scuti and more | Arcosmos`,
      description:
        "How big is Betelgeuse beside the Sun? Antares, UY Scuti, Stephenson 2-18 and VY Canis Majoris, the planets beside Earth and Jupiter, and exoplanets beside both: each pair drawn to scale, with how many times wider and how many would fit inside, from measured radii and their uncertainties.",
      canonical: siteUrl("/compare"),
      structuredData: listGraph("/compare"),
      image: SHARE_IMAGES.sizes,
    }),
  component: ComparisonsIndex,
});

function ComparisonsIndex() {
  const groups = Route.useLoaderData();
  if (groups.length === 0) return <ListUnreachable title={TITLE} />;
  return (
    <ContentPage>
      <PageHeading eyebrow="Star lists" title={TITLE}>
        <p>
          Stars and planets side by side, at their true relative size. Each comparison draws the two
          bodies to scale and says how many times wider one is, how many would fit inside it, and
          where its radius comes from. Any two others can be compared from either page's search.
        </p>
      </PageHeading>

      {groups.map((group) => (
        <PageSection key={group.title} title={group.title}>
          <ul className="grid gap-x-6 gap-y-2 text-md sm:grid-cols-2 lg:grid-cols-3">
            {group.pages.map((page) => (
              <li key={page.path}>
                <Link
                  to="/compare/$pair"
                  params={{ pair: pairOfPath(page.path) }}
                  className={cn(LINK, "text-foreground/85")}
                >
                  {page.objects[0].name} vs {page.objects[1].name}
                </Link>
              </li>
            ))}
          </ul>
        </PageSection>
      ))}

      <ListNotes title="About these comparisons">
        <p>
          Each star is drawn at the radius the Arcosmos API leads with: one derived from a measured
          angular diameter and a parallax where there is one, else a published radius, else one
          derived from an estimated diameter or from a luminosity and a temperature. A planet is
          drawn at its published radius. Each page names the measurements behind its radii, with
          their uncertainties and the papers they come from.
        </p>
        <p>
          The largest stars are known far less precisely than the Sun: their distances are
          uncertain, and they have no sharp edge, so a ratio such as Betelgeuse's to the Sun's is
          good to a tenth or so, as its page says.
        </p>
      </ListNotes>
    </ContentPage>
  );
}
