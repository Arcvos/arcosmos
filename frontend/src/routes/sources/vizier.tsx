import { createFileRoute, Link } from "@tanstack/react-router";
import { SIZES_HOME } from "#/components/apps/sizes/examples";
import { Card } from "#/components/ui/card";
import { Endpoints, SourcePage, type Endpoint, type Fact } from "#/components/sources/SourcePage";
import { pageHead, siteUrl } from "#/lib/site";
import { sourceGraph } from "#/lib/structured-data";
import { PageSection } from "#/components/layout/ContentPage";
import { Code, List, ExternalLink, Note } from "#/components/ui/prose";
import { LINK } from "#/components/ui/looks";

export const Route = createFileRoute("/sources/vizier")({
  head: () =>
    pageHead({
      title: "VizieR | Data sources | Arcosmos",
      description:
        "How Arcosmos uses VizieR, the CDS library of published astronomical catalogs: popular catalogs hosted in full, among them CNS5 and GCNS, which map the stars around the Sun, Hipparcos for the brightest stars, and JMDC's and JSDC's star diameters.",
      canonical: siteUrl("/sources/vizier"),
      structuredData: sourceGraph("/sources/vizier"),
    }),
  component: VizierPage,
});

const FACTS: Fact[] = [
  { label: "Operated by", value: "CDS, the Strasbourg Astronomical Data Center" },
  { label: "Covers", value: "More than 20,000 catalogs and tables from journals and surveys" },
  {
    label: "In Arcosmos",
    value: "Five popular catalogs hosted in full: CNS5, GCNS, Hipparcos, JMDC and JSDC",
  },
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
    name: "Hipparcos, the New Reduction",
    short: "Hipparcos",
    vizierId: "I/311",
    paper: "van Leeuwen 2007",
    covers:
      "Parallaxes and proper motions of the 117,955 Hipparcos stars from the 2007 re-reduction of the satellite's data, with the mission's Hp magnitudes and colors. It includes the brightest stars, which are too bright for Gaia.",
  },
  {
    name: "JMMC Measured Stellar Diameters Catalogue",
    short: "JMDC",
    vizierId: "II/345",
    paper: "Duvert 2016; Chelli et al. 2016",
    covers:
      "About 2,000 angular diameters of about 1,000 stars, each measured directly by interferometry or lunar occultation, as published since the 1930s.",
  },
  {
    name: "JMMC Stellar Diameters Catalogue, version 2",
    short: "JSDC",
    vizierId: "II/346",
    paper: "Bourges et al. 2017; Chelli et al. 2016",
    covers:
      "Angular diameters of 465,877 Hipparcos and Tycho stars, estimated from their magnitudes and spectral types through relations calibrated on measured diameters. Estimates, not measurements.",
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
    path: "/stars/bright",
    does: "The Hipparcos stars, brightest first, with the G magnitude and color Gaia would have measured.",
  },
  {
    path: "/objects/{identifier}",
    does: "A star's Hipparcos astrometry and photometry, its measured and estimated angular diameters, and the radius derived from them.",
  },
  {
    path: "/catalogs/{id}/records/{key}",
    does: "One CNS5, GCNS, Hipparcos or JSDC row, or every JMDC measurement of a star, exactly as published.",
  },
];

function VizierPage() {
  return (
    <SourcePage
      name="VizieR"
      summary="VizieR is CDS's library of published astronomical catalogs. Arcosmos hosts popular catalogs from it in full: the two that map the stars around the Sun, Hipparcos for the brightest stars, and two catalogs of star diameters, one measured and one estimated."
      homepage={{ href: "https://vizier.cds.unistra.fr/", label: "VizieR at CDS" }}
      facts={FACTS}
    >
      <PageSection id="what" title="What it is">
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
      </PageSection>

      <PageSection id="usage" title="How Arcosmos uses it">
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
              <Card size="sm" className="w-full">
                <p className="flex items-baseline justify-between gap-2">
                  <span className="text-md font-semibold text-foreground">{catalog.short}</span>
                  <ExternalLink
                    href={`https://cdsarc.cds.unistra.fr/viz-bin/cat/${catalog.vizierId}`}
                    className="font-mono text-xs"
                  >
                    {catalog.vizierId}
                  </ExternalLink>
                </p>
                <p className="text-foreground/85">{catalog.name}</p>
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
      </PageSection>

      <PageSection id="nearby-stars" title="The nearby-stars table">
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
      </PageSection>

      <PageSection id="bright-stars" title="The brightest stars">
        <p>
          Gaia can't measure the brightest stars well, and most of the stars that look brightest are
          luminous and far away, beyond the nearby-stars table: Betelgeuse, Rigel, Antares, Deneb.
          Hipparcos measured a parallax for nearly every star visible to the naked eye, so Arcosmos
          hosts its catalog as a table of its own.
        </p>
        <List>
          <li>
            Parallaxes and proper motions are the 2007 re-reduction's. The Hp magnitudes and the B−V
            and V−I colors are the original 1997 catalogue's, which the re-reduction repeats.
          </li>
          <li>
            Positions are at the catalog's epoch, J1991.25, converted from the radians it publishes
            to degrees.
          </li>
          <li>
            The file has no marker for a missing value: a star with no color has zeros where its
            colors would be. Arcosmos reads those as missing, never as a color of zero.
          </li>
          <li>
            Each star is linked to its object by its HIP number, so looking up a star lists
            Hipparcos's parallax, proper motion, Hp and colors among its measurements.
          </li>
        </List>
        <p>
          <Code>GET /stars/bright</Code> lists the Hipparcos stars brightest first. With each it
          gives the G magnitude, BP−RP color and absolute G magnitude Gaia would have measured,
          derived from Hp and the colors by Gaia EDR3's own relations (Riello et al. 2021) and
          marked as derived. No correction is made for interstellar dust, which matters at these
          distances. The{" "}
          <Link to="/apps/hr" className={LINK}>
            H–R diagram
          </Link>{" "}
          uses them to place the supergiants beside the nearby stars.
        </p>
      </PageSection>

      <PageSection id="star-sizes" title="Star sizes">
        <p>Two catalogs from JMMC give the angular sizes of stars, in different ways:</p>
        <List>
          <li>
            <strong className="font-semibold text-foreground">JMDC</strong> collects diameters
            measured directly, one row per published measurement, each with its method, band and
            paper. Arcosmos hosts the copy CDS holds, from 2021.
          </li>
          <li>
            <strong className="font-semibold text-foreground">JSDC</strong> estimates diameters from
            each star's magnitudes and spectral type, through surface-brightness relations
            calibrated on JMDC. The API keeps them apart as their own quantity, so an estimate is
            never taken for a measurement, and gives each with JSDC's chi-square, which says how far
            the estimates from different pairs of magnitudes disagree.
          </li>
        </List>
        <p>
          JSDC names each star by its SIMBAD name or a designation such as an HD number, and
          Arcosmos links it to the object of that name only when JSDC's position lies within 10
          arcminutes of the object's. That links 463,960 of JSDC's 465,877 stars. Checked against
          JMDC, the median estimate is within 2.5% of the measured diameter in every luminosity
          class, supergiants included.
        </p>
        <p>
          From an angular diameter and a distance, the API derives a star's radius, naming the
          method and the measurements it used and carrying their uncertainties through:
        </p>
        <List>
          <li>
            A measured diameter comes first: one chosen for the{" "}
            <Link to="/sources/literature" className={LINK}>
              literature compilation
            </Link>
            , else JMDC's most precise with an error. A few rows are listed but not used: diameters
            a paper adopted rather than measured, those of a paper whose errors JMDC copied too
            small, three under the wrong star, and one its own paper doubts.
          </li>
          <li>
            JSDC's estimate is used only when no measured diameter qualifies and no paper's radius
            is hosted for the star, and not when JSDC flags it with a chi-square above 5.
          </li>
          <li>
            The distance comes from a parallax, SIMBAD's or else the most precise, at 5 sigma or
            better, unless the literature compilation gives a distance to use instead.
          </li>
        </List>
        <p>
          With JSDC, about 83% of the Hipparcos stars brighter than Hp = 6 have a radius, against
          about 10% from measured diameters alone. The{" "}
          <Link {...SIZES_HOME} className={LINK}>
            Size comparison
          </Link>{" "}
          draws two of them side by side, and says which kind of radius each is.
        </p>
      </PageSection>

      <PageSection id="api" title="In the API">
        <Endpoints items={ENDPOINTS} />
      </PageSection>

      <PageSection id="credit" title="Credit">
        <p>
          Cite each catalog's paper, along with VizieR. <Code>GET /catalogs</Code> gives the full
          citation for every hosted catalog. VizieR asks for this acknowledgement:
        </p>
        <Note as="blockquote">
          This research has made use of the VizieR catalogue access tool, CDS, Strasbourg, France
          (DOI: 10.26093/cds/vizier).
        </Note>
        <p>
          Every API response that draws on a VizieR catalog names it in{" "}
          <Code>metadata.catalogs</Code>, with its release and citation.
        </p>
      </PageSection>
    </SourcePage>
  );
}
