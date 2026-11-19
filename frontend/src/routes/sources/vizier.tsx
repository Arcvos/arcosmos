import { createFileRoute } from "@tanstack/react-router";
import { Card } from "#/components/ui/card";
import {
  Code,
  Credit,
  Endpoints,
  ExternalLink,
  List,
  Section,
  SourcePage,
  type Endpoint,
  type Fact,
} from "#/components/sources/SourcePage";

export const Route = createFileRoute("/sources/vizier")({
  head: () => ({
    meta: [
      { title: "VizieR | Data sources | Arcosmos" },
      {
        name: "description",
        content:
          "How Arcosmos uses VizieR, the CDS library of published astronomical catalogs: popular catalogs hosted in full, starting with CNS5 and GCNS, which map the stars around the Sun, and JMDC's measured star diameters.",
      },
    ],
  }),
  component: VizierPage,
});

const FACTS: Fact[] = [
  { label: "Operated by", value: "CDS, the Strasbourg Astronomical Data Center" },
  { label: "Covers", value: "More than 20,000 catalogs and tables from journals and surveys" },
  { label: "In Arcosmos", value: "Popular catalogs hosted in full: CNS5, GCNS and JMDC so far" },
  { label: "Credit", value: "Each catalog's paper, plus VizieR" },
];

type HostedCatalog = {
  name: string;
  short: string;
  vizierId: string;
  paper: string;
  covers: string;
};

const HOSTED: HostedCatalog[] = [
  {
    name: "Fifth Catalogue of Nearby Stars",
    short: "CNS5",
    vizierId: "J/A+A/670/A19",
    paper: "Golovin et al. 2023",
    covers:
      "Every known star and brown dwarf within 25 parsecs of the Sun, compiled from Gaia EDR3, Hipparcos and ground-based infrared parallaxes.",
  },
  {
    name: "Gaia Catalogue of Nearby Stars",
    short: "GCNS",
    vizierId: "J/A+A/649/A6",
    paper: "Gaia Collaboration, Smart et al. 2021",
    covers:
      "Gaia EDR3 sources likely within 100 parsecs of the Sun, cleaned of spurious astrometric solutions.",
  },
  {
    name: "JMMC Measured Stellar Diameters Catalogue",
    short: "JMDC",
    vizierId: "II/345",
    paper: "Duvert 2016; Chelli et al. 2016",
    covers:
      "About 2,000 angular diameters of about 1,000 stars, each measured directly by interferometry or lunar occultation, as published since the 1930s.",
  },
];

const ENDPOINTS: Endpoint[] = [
  {
    path: "/stars",
    does: "Search the nearby-stars table by distance, magnitude, color and parallax precision.",
  },
  {
    path: "/objects/{identifier}/nearby",
    does: "Stars within a 3D radius of a star, nearest first.",
  },
  { path: "/sky/nearby", does: "The same, around any point in space." },
  { path: "/objects/{identifier}/distance/{other}", does: "The distance between two stars." },
  {
    path: "/objects/{identifier}",
    does: "A star's measured angular diameters from JMDC, each with its method, band and paper.",
  },
  {
    path: "/catalogs/{id}/records/{key}",
    does: "One CNS5 or GCNS row, or every JMDC measurement of a star, exactly as published.",
  },
];

function VizierPage() {
  return (
    <SourcePage
      name="VizieR"
      summary="VizieR is CDS's library of published astronomical catalogs. Arcosmos hosts popular catalogs from it in full, starting with the two that map the stars around the Sun and a compilation of measured star diameters."
      homepage={{ href: "https://vizier.cds.unistra.fr/", label: "VizieR at CDS" }}
      facts={FACTS}
    >
      <Section id="what" title="What it is">
        <p>
          When astronomers publish a catalog with a paper, the tables usually go to VizieR. Each
          catalog has an identifier built from the journal, volume and page, such as{" "}
          <Code>J/A+A/670/A19</Code>, and a standard ReadMe that documents every column: its label,
          format, unit and range of values.
        </p>
        <p>
          VizieR holds everything from a single table in one paper to the full releases of large
          surveys such as Gaia and 2MASS.
        </p>
      </Section>

      <Section id="usage" title="How Arcosmos uses it">
        <p>
          Arcosmos hosts the most-used catalogs in full. For each one, it downloads the ReadMe and
          data files exactly as deposited at CDS, falling back to the NAOJ mirror in Tokyo when CDS
          is unreachable, and keeps the original files. Every value is checked against the limits
          the ReadMe declares before a catalog goes live.
        </p>
        <p>
          Columns keep their CDS labels, so a hosted table matches its VizieR documentation column
          for column, and every row records the line of the original file it came from.
        </p>
        <p>The catalogs hosted so far:</p>
        <ul className="grid gap-3 sm:grid-cols-2">
          {HOSTED.map((catalog) => (
            <li key={catalog.short} className="flex">
              <Card className="w-full gap-2 px-4">
                <p className="flex items-baseline justify-between gap-2">
                  <span className="font-medium text-foreground">{catalog.short}</span>
                  <ExternalLink
                    href={`https://cdsarc.cds.unistra.fr/viz-bin/cat/${catalog.vizierId}`}
                    className="font-mono text-xs"
                  >
                    {catalog.vizierId}
                  </ExternalLink>
                </p>
                <p className="text-foreground/90">{catalog.name}</p>
                <p className="leading-relaxed text-muted-foreground">{catalog.covers}</p>
                <p className="text-xs text-muted-foreground">{catalog.paper}</p>
              </Card>
            </li>
          ))}
        </ul>
        <p>
          More popular catalogs will follow. Catalogs outside that set are planned to be fetched
          from VizieR on demand, throttled and cached.
        </p>
      </Section>

      <Section id="nearby-stars" title="The nearby-stars table">
        <p>
          Together, CNS5 and GCNS make one 3D table of the stars around the Sun, which every
          nearby-star search runs on:
        </p>
        <List>
          <li>
            Inside 25 parsecs, CNS5 is authoritative. Its authors removed spurious sources and added
            bright stars and companions that Gaia misses.
          </li>
          <li>From 25 parsecs out to about 100, GCNS fills in.</li>
          <li>
            Some CNS5 stars have no Gaia ID. For each, Arcosmos looks for the same star in GCNS by
            position and parallax, so it isn't listed twice.
          </li>
        </List>
        <p>
          Each star's position is stored in parsecs with the Sun at the origin, and every row names
          the catalog, release and line it came from.
        </p>
      </Section>

      <Section id="api" title="In the API">
        <Endpoints items={ENDPOINTS} />
      </Section>

      <Section id="credit" title="Credit">
        <p>
          Cite each catalog's paper, along with VizieR. <Code>GET /catalogs</Code> gives the full
          citation for every hosted catalog. VizieR asks for this acknowledgement:
        </p>
        <Credit>
          This research has made use of the VizieR catalogue access tool, CDS, Strasbourg, France
          (DOI: 10.26093/cds/vizier).
        </Credit>
        <p>
          Every API response that draws on a VizieR catalog names it in{" "}
          <Code>metadata.catalogs</Code>, with its release and citation.
        </p>
      </Section>
    </SourcePage>
  );
}
