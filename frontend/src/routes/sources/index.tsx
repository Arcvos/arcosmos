import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowRightIcon } from "lucide-react";
import { ContentPage, PageHeading, PageSection } from "#/components/layout/ContentPage";
import { DATA_SOURCES } from "#/components/sources/sources";
import { pageHead, siteUrl } from "#/lib/site";
import { SOURCES_CRUMB, breadcrumbs } from "#/lib/structured-data";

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
      <PageHeading eyebrow="Data sources" title="Where the Data Comes From">
        <p>
          Arcosmos hosts the most-used public astronomical catalogs on its own servers and puts them
          behind one API: ESA's Gaia mission, CDS's SIMBAD and VizieR, and the NASA Exoplanet
          Archive. Every value keeps its uncertainty and names the catalog release it came from.
        </p>
      </PageHeading>
      <PageSection title="Sources">
        <ul className="grid gap-3 sm:grid-cols-2">
          {DATA_SOURCES.map((source) => (
            <li key={source.title} className="flex">
              <Link
                to={source.to}
                className="group flex w-full flex-col gap-1.5 rounded-xl border border-border bg-background/40 p-5 transition-colors hover:border-nebula/50 hover:bg-secondary/40"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-medium text-foreground">{source.title}</h3>
                  <ArrowRightIcon className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                </div>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {source.description}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      </PageSection>
    </ContentPage>
  );
}
