import { createFileRoute, Link } from "@tanstack/react-router";
import { Endpoints, SourcePage, type Endpoint, type Fact } from "#/components/sources/SourcePage";
import { pageHead, siteUrl } from "#/lib/site";
import { sourceGraph } from "#/lib/structured-data";
import { LINK } from "#/components/ui/looks";
import { PageSection } from "#/components/layout/ContentPage";
import { Code, List, Note } from "#/components/ui/prose";

export const Route = createFileRoute("/sources/nasa-exoplanet-archive")({
  head: () =>
    pageHead({
      title: "NASA Exoplanet Archive | Data sources | Arcosmos",
      description:
        "How Arcosmos uses the NASA Exoplanet Archive: every confirmed planet, every published parameter set and every host star, hosted in full with uncertainties and limits as published.",
      canonical: siteUrl("/sources/nasa-exoplanet-archive"),
      structuredData: sourceGraph("/sources/nasa-exoplanet-archive"),
    }),
  component: ExoplanetArchivePage,
});

const FACTS: Fact[] = [
  {
    label: "Operated by",
    value: "NASA Exoplanet Science Institute at Caltech/IPAC, for NASA",
  },
  {
    label: "Covers",
    value: "More than 6,000 confirmed planets, their published solutions and their host stars",
  },
  { label: "In Arcosmos", value: "Hosted in full, as dated snapshots" },
  { label: "Updates", value: "Continuously, with no numbered releases" },
];

const ENDPOINTS: Endpoint[] = [
  {
    path: "/exoplanets",
    does: "Search confirmed planets by distance, radius, mass, orbital period, temperature, insolation and discovery.",
  },
  { path: "/objects/{identifier}/planets", does: "The planets that orbit a star." },
  {
    path: "/objects/{identifier}/solutions",
    does: "Every published parameter set for a planet or its host star.",
  },
  {
    path: "/objects/{identifier}/system",
    does: "A star's whole system in one response: its stars and their planets.",
  },
];

function ExoplanetArchivePage() {
  return (
    <SourcePage
      name="NASA Exoplanet Archive"
      summary="The NASA Exoplanet Archive records every confirmed exoplanet and every parameter set published for it. Arcosmos hosts it in full and links each planet to its star."
      homepage={{
        href: "https://exoplanetarchive.ipac.caltech.edu/",
        label: "The archive at Caltech/IPAC",
      }}
      facts={FACTS}
    >
      <PageSection id="what" title="What it is">
        <p>
          The archive adds a planet once its discovery is published and confirmed, then records each
          paper's solution for it: orbital period, radius, mass, equilibrium temperature and more,
          each with its uncertainties. Well-studied planets have many solutions, and they don't
          always agree.
        </p>
        <p>Arcosmos hosts three of its tables:</p>
        <List>
          <li>
            <strong className="font-semibold text-foreground">Planetary Systems</strong>, one row
            per planet per published solution. The archive flags one solution per planet as its
            default.
          </li>
          <li>
            <strong className="font-semibold text-foreground">
              Planetary Systems Composite Parameters
            </strong>
            , one row per planet, each value taken from whichever paper had it. Values in one row
            can come from different papers.
          </li>
          <li>
            <strong className="font-semibold text-foreground">Stellar Hosts</strong>, one row per
            host star per published stellar solution.
          </li>
        </List>
      </PageSection>

      <PageSection id="usage" title="How Arcosmos uses it">
        <p>
          The archive updates continuously and has no numbered releases, so each load is a dated
          snapshot taken over its TAP service. Column names and types stay as the archive publishes
          them.
        </p>
        <p>
          Uncertainties are kept exactly as published: the upper and lower errors separately, the
          flags that mark a value as an upper or lower limit, and each value as originally reported,
          at its original precision.
        </p>
        <p>
          Each planet is linked to its host star, and each host to the same star in the other
          catalogs through shared identifiers such as Gaia DR3, Hipparcos and TIC numbers. So a
          planet search, a nearby-star search and a name lookup all land on the same star.
        </p>
        <p>
          Exoplanet search compares the published nominal values. A limit counts only toward the
          bound it settles: an upper limit can meet a maximum, a lower limit a minimum. With{" "}
          <Code>calculated=exclude</Code>, values the archive calculated itself, rather than took
          from a paper, don't count toward a bound.
        </p>
        <p>
          The{" "}
          <Link to="/apps/system" search={{ q: "TRAPPIST-1" }} className={LINK}>
            System viewer
          </Link>{" "}
          shows this data at work: a star's planets drawn from the composite values, with every
          paper's parameters side by side.
        </p>
      </PageSection>

      <PageSection id="api" title="In the API">
        <Endpoints items={ENDPOINTS} />
      </PageSection>

      <PageSection id="credit" title="Credit">
        <p>The archive asks that work using its data include this acknowledgement:</p>
        <Note as="blockquote">
          This research has made use of the NASA Exoplanet Archive, which is operated by the
          California Institute of Technology, under contract with the National Aeronautics and Space
          Administration under the Exoplanet Exploration Program.
        </Note>
        <p>
          Every API response that draws on the archive names it in <Code>metadata.catalogs</Code>,
          with its snapshot date and citation.
        </p>
      </PageSection>
    </SourcePage>
  );
}
