import { Link, createFileRoute } from "@tanstack/react-router";
import { ContentPage, PageHeading } from "#/components/layout/ContentPage";
import { DATA_SOURCES } from "#/components/sources/sources";
import { pageHead, siteUrl } from "#/lib/site";
import { SOURCES_CRUMB, breadcrumbs } from "#/lib/structured-data";
import { LinkCard } from "#/components/ui/card";
import { LINK_PANEL } from "#/components/ui/looks";

// The data sources on one page, each linking to its own: what Arcosmos holds of it, how the
// API uses it, and how to credit it.
export const Route = createFileRoute("/sources/")({
  head: () =>
    pageHead({
      title: "Data sources: Gaia, SIMBAD, VizieR and the NASA Exoplanet Archive | Arcosmos",
      description:
        "The astronomical catalogs behind Arcosmos and its API: ESA's Gaia, SIMBAD, VizieR catalogs, the NASA Exoplanet Archive and a literature compilation. What is hosted, how each is used and how to cite it.",
      canonical: siteUrl("/sources"),
      structuredData: [breadcrumbs([SOURCES_CRUMB])],
    }),
  component: SourcesPage,
});

function SourcesPage() {
  return (
    <ContentPage>
      <PageHeading eyebrow="Data sources" title="Where the data comes from">
        <p>
          Arcosmos hosts the most-used public astronomical catalogs on its own servers and puts them
          behind one API: ESA's Gaia mission, CDS's SIMBAD and VizieR, and the NASA Exoplanet
          Archive. Every value keeps its uncertainty and names the catalog release it came from.
        </p>
      </PageHeading>
      <ul className="grid gap-3 sm:grid-cols-2">
        {DATA_SOURCES.map((source) => (
          <li key={source.title} className="flex">
            <Link to={source.to} className={LINK_PANEL}>
              <LinkCard as="h2" title={source.title}>
                {source.description}
              </LinkCard>
            </Link>
          </li>
        ))}
      </ul>
    </ContentPage>
  );
}
