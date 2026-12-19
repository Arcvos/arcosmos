import { Link, createFileRoute } from "@tanstack/react-router";
import { AppCards } from "#/components/apps/AppCards";
import { ContentPage, PageHeading, PageSection } from "#/components/layout/ContentPage";
import { pageHead, siteUrl } from "#/lib/site";
import { APPS_CRUMB, breadcrumbs } from "#/lib/structured-data";

// Every app on one page: the place the header's Apps menu, the footer and the home page point
// to, and the page a search for the apps as a whole lands on.
export const Route = createFileRoute("/apps/")({
  head: () =>
    pageHead({
      title: "Free interactive astronomy apps | Arcosmos",
      description:
        "Free astronomy apps on real catalog data: compare star sizes, fly through 3D maps of the nearest stars and the whole Milky Way, explore an interactive HR diagram, and look up any star or exoplanet.",
      canonical: siteUrl("/apps"),
      structuredData: [breadcrumbs([APPS_CRUMB])],
    }),
  component: AppsPage,
});

function AppsPage() {
  return (
    <ContentPage>
      <PageHeading eyebrow="Apps" title="Explore the Sky">
        <p>
          Free astronomy apps on real catalog data: star size comparisons, 3D maps of the nearest
          stars and of the whole Milky Way, an interactive Hertzsprung–Russell diagram, and lookups
          for any star, exoplanet or galaxy. Nothing to install and no account needed.
        </p>
        <p>
          Every app is built on the{" "}
          <Link to="/docs/api" className="text-foreground underline underline-offset-4">
            Arcosmos API
          </Link>{" "}
          and shows the calls it makes, so anything you see can be fetched again. Values are printed
          as their catalogs publish them, with their uncertainties and sources.
        </p>
      </PageHeading>
      <PageSection title="Apps">
        <AppCards />
      </PageSection>
    </ContentPage>
  );
}
