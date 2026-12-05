import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Code,
  Credit,
  Endpoints,
  LINK_CLASS,
  List,
  Section,
  SourcePage,
  type Endpoint,
  type Fact,
} from "#/components/sources/SourcePage";
import { pageHead, siteUrl } from "#/lib/site";
import { sourceGraph } from "#/lib/structured-data";

export const Route = createFileRoute("/sources/gaia")({
  head: () =>
    pageHead({
      title: "Gaia | Data sources | Arcosmos",
      description:
        "How Arcosmos uses ESA's Gaia mission: every Gaia DR3 source hosted on Arcosmos's own storage and looked up by its ID, Gaia astrometry and photometry for the stars around the Sun, and DR4 kept apart under its own name.",
      canonical: siteUrl("/sources/gaia"),
      structuredData: sourceGraph("/sources/gaia"),
    }),
  component: GaiaPage,
});

const FACTS: Fact[] = [
  {
    label: "Operated by",
    value: "European Space Agency, processed by the Gaia DPAC consortium",
  },
  { label: "Covers", value: "About 1.8 billion sources across the whole sky" },
  { label: "Release", value: "DR3, published June 2022. DR4 arrives December 2026." },
  {
    label: "In Arcosmos",
    value: "Every DR3 source hosted, in the 32 columns most queries need",
  },
];

const ENDPOINTS: Endpoint[] = [
  {
    path: "/objects/{identifier}",
    does: (
      <>
        Any Gaia DR3 source by its designation, such as <Code>Gaia DR3 5853498713190525696</Code>,
        with Gaia's position, parallax, proper motion, radial velocity, magnitudes and RUWE.
      </>
    ),
  },
  {
    path: "/catalogs/gaia-dr3/records/{source_id}",
    does: "One source's row, for any of the 1.8 billion, exactly as Gaia publishes it.",
  },
  {
    path: "/stars",
    does: "Search nearby stars by Gaia G magnitude, BP−RP color, absolute G magnitude and parallax precision.",
  },
  {
    path: "/objects/{identifier}/nearby",
    does: "Stars within a 3D radius of a star. Beyond 25 parsecs, positions and parallaxes come from GCNS.",
  },
];

function GaiaPage() {
  return (
    <SourcePage
      name="Gaia"
      summary="ESA's Gaia mission measured the position, distance, motion and brightness of about 1.8 billion stars and other sources. It is the backbone of modern stellar astronomy. Arcosmos hosts every source of its third data release, and the other catalogs on these pages identify stars by their Gaia source IDs."
      homepage={{ href: "https://www.cosmos.esa.int/gaia", label: "Gaia at ESA" }}
      facts={FACTS}
    >
      <Section id="what" title="What it is">
        <p>
          Gaia is a space observatory that scanned the whole sky over and over from 2014 to 2025.
          For each source it measured a position, a parallax (which gives the distance), a proper
          motion across the sky, and brightness in three bands: G, plus the bluer BP and redder RP.
          Every value comes with its standard error, and the errors of the five astrometric
          parameters come with their correlations.
        </p>
        <p>
          Gaia publishes in numbered data releases. Each release reprocesses every observation up to
          that point, so values change between releases, and so can the list of sources. DR3 covers
          the first 34 months of observations. DR4 covers 66.
        </p>
      </Section>

      <Section id="dr3" title="Every DR3 source">
        <p>
          Arcosmos hosts all 1,811,709,771 sources of Gaia DR3 on its own storage, as Parquet files
          split into HEALPix tiles across the sky, so a lookup never waits on ESA's archive. Each
          source keeps the 32 columns most queries need, with the types Gaia publishes:
        </p>
        <List>
          <li>
            <Code>source_id</Code>, the position, the parallax and the proper motion, each with its
            standard error. Positions are at epoch J2016.0.
          </li>
          <li>
            The 10 correlations between those five parameters, without which a position can't be
            carried to another epoch correctly.
          </li>
          <li>G, BP and RP magnitudes, each with its flux over error, and the RVS magnitude.</li>
          <li>The radial velocity and its error, for the sources that have one.</li>
          <li>
            RUWE, the astrometric quality indicator, and which parameters were solved, which says
            whether a parallax was measured at all.
          </li>
        </List>
        <p>
          Gaia's other columns are planned to be fetched from ESA's archive when asked for, then
          cached.
        </p>
        <p>
          The sources come from the public copy of DR3 on AWS Open Data, checked against ESA's own
          archive and bulk files. That check found two faults in the copy:
        </p>
        <List>
          <li>
            It holds 511,038 sources three times over. Arcosmos keeps each once, after checking the
            copies are identical.
          </li>
          <li>
            Its double-precision values (position, parallax and proper motion) were rounded when it
            was made. About one in five differs from ESA's in its last digits, by at most about
            0.002% of its own error. They're kept as the copy holds them. Every other column matches
            ESA's exactly.
          </li>
        </List>
      </Section>

      <Section id="usage" title="How Arcosmos uses it">
        <p>
          Every Gaia DR3 source is an object in the API. A designation such as{" "}
          <Code>Gaia DR3 5853498713190525696</Code> resolves like any other name:
        </p>
        <List>
          <li>
            About 14.5 million sources are linked through SIMBAD to a known object, and resolve to
            it, with everything the other catalogs say about it.
          </li>
          <li>
            Any other source is read from the hosted files when asked for. It has Gaia's position
            with its error ellipse, parallax, proper motion, radial velocity, G, BP and RP
            magnitudes and RUWE, but no type, other names or relations.
          </li>
          <li>
            Gaia publishes each band's flux over its error, not a magnitude error, so the magnitudes
            carry no uncertainty. The source's record has those columns.
          </li>
          <li>
            Gaia's single-precision values are written with the fewest digits that give the same
            value back: <Code>8.984749</Code>, not <Code>8.984748840332031</Code>.
          </li>
        </List>
        <p>
          Gaia DR3 source IDs also tie catalogs together. When the NASA Exoplanet Archive, CNS5,
          GCNS or SIMBAD name the same Gaia source, Arcosmos treats their records as one object. In
          the apps' search boxes, a bare number of 10 to 19 digits is read as a Gaia DR3 source ID.
        </p>
        <p>
          For the stars around the Sun, two catalogs built on Gaia data, both loaded from{" "}
          <Link to="/sources/vizier" hash="nearby-stars" className={LINK_CLASS}>
            VizieR
          </Link>
          , make the 3D table that every nearby-star search runs on: the{" "}
          <strong className="font-medium text-foreground">Gaia Catalogue of Nearby Stars</strong>{" "}
          (GCNS), out to about 100 parsecs, and the{" "}
          <strong className="font-medium text-foreground">Fifth Catalogue of Nearby Stars</strong>{" "}
          (CNS5), every known star and brown dwarf within 25.
        </p>
        <p>Cone searches don't include Gaia sources yet.</p>
      </Section>

      <Section id="dr4" title="DR4, under its own name">
        <p>
          Gaia DR4 arrives in December 2026, and Arcosmos will host it once ESA publishes its bulk
          files. It goes alongside DR3, not in its place:
        </p>
        <List>
          <li>
            DR4 has its own list of sources. A DR3 <Code>source_id</Code> isn't guaranteed to name
            the same star in DR4, so each release is kept under its own name, such as{" "}
            <Code>gaia-dr3</Code>, and a value always says which release it came from.
          </li>
          <li>
            DR3's IDs stay in use for a while. SIMBAD took about two months to link Gaia DR2's IDs
            and over a year to link EDR3's.
          </li>
          <li>
            DR4 publishes a table linking its sources to DR3's, which ties them to DR3, and so to
            SIMBAD, from the start.
          </li>
        </List>
      </Section>

      <Section id="api" title="In the API">
        <Endpoints items={ENDPOINTS} />
      </Section>

      <Section id="credit" title="Credit">
        <p>
          Cite the Gaia mission paper (Gaia Collaboration, Prusti et al. 2016, A&amp;A 595, A1) and
          the DR3 paper (Gaia Collaboration, Vallenari et al. 2023, A&amp;A 674, A1). Gaia asks that
          work using its data also include this acknowledgement:
        </p>
        <Credit>
          This work has made use of data from the European Space Agency (ESA) mission Gaia
          (https://www.cosmos.esa.int/gaia), processed by the Gaia Data Processing and Analysis
          Consortium (DPAC, https://www.cosmos.esa.int/web/gaia/dpac/consortium). Funding for the
          DPAC has been provided by national institutions, in particular the institutions
          participating in the Gaia Multilateral Agreement.
        </Credit>
        <p>
          Every API response that draws on Gaia data lists the catalogs behind it in{" "}
          <Code>metadata.catalogs</Code>, each with its release and citation.
        </p>
      </Section>
    </SourcePage>
  );
}
