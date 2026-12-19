import { createFileRoute, Link } from "@tanstack/react-router";
import { Endpoints, SourcePage, type Endpoint, type Fact } from "#/components/sources/SourcePage";
import { pageHead, siteUrl } from "#/lib/site";
import { sourceGraph } from "#/lib/structured-data";
import { PageSection } from "#/components/layout/ContentPage";
import { Code, List, Note } from "#/components/ui/prose";
import { LINK } from "#/components/ui/looks";

export const Route = createFileRoute("/sources/gaia")({
  head: () =>
    pageHead({
      title: "Gaia | Data sources | Arcosmos",
      description:
        "How Arcosmos uses ESA's Gaia mission: every source of Gaia DR3 and DR4 hosted on Arcosmos's own storage and looked up by its ID, DR4's astrophysical parameters as labelled model estimates, and the two releases kept apart under their own names.",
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
  {
    label: "Covers",
    value: "About 2.0 billion sources in DR4's main catalogue and 1.8 billion in DR3's",
  },
  { label: "Release", value: "DR4, published December 2, 2026. DR3, published June 2022." },
  {
    label: "In Arcosmos",
    value: "Every source of both: 32 columns for DR3, 98 for DR4 with its astrophysical parameters",
  },
];

const ENDPOINTS: Endpoint[] = [
  {
    path: "/objects/{identifier}",
    does: (
      <>
        Any Gaia DR3 or DR4 source by its designation, such as{" "}
        <Code>Gaia DR4 5255978086921291648</Code>, with Gaia's position, parallax, proper motion,
        radial velocity, magnitudes and RUWE, and DR4's model estimates.
      </>
    ),
  },
  {
    path: "/catalogs/gaia-dr3/records/{source_id}",
    does: "One DR3 source's row, for any of the 1.8 billion, exactly as Gaia publishes it.",
  },
  {
    path: "/catalogs/gaia-dr4/records/{source_id}",
    does: "One DR4 source's row, for any of the 2.0 billion: its 98 columns, the core first, then its astrophysical parameters.",
  },
  {
    path: "/catalogs/gaia-dr3/cone",
    does: "DR3's sources within up to 1° of a position, a page at a time, with bounds on G and parallax.",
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
      summary="ESA's Gaia mission measured the position, distance, motion and brightness of about two billion stars and other sources. It is the backbone of modern stellar astronomy. Arcosmos hosts every source of its third and fourth data releases, each under its own name, and the other catalogs on these pages identify stars by their Gaia DR3 source IDs."
      homepage={{ href: "https://www.cosmos.esa.int/gaia", label: "Gaia at ESA" }}
      facts={FACTS}
    >
      <PageSection id="what" title="What it is">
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
          the first 34 months of observations. DR4, published on December 2, 2026, covers 66, from
          July 2014 to January 2020.
        </p>
      </PageSection>

      <PageSection id="dr3" title="Every DR3 source">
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
      </PageSection>

      <PageSection id="dr4" title="Every DR4 source">
        <p>
          Arcosmos hosts all 2,000,033,276 sources of <Code>gaia_source</Code>, DR4's main
          catalogue, read from ESA's bulk files on the day it was published and tiled as DR3 is.
          DR4's values are consolidated: for each source ESA chose the solution that suits it best,
          which may be a binary orbit rather than a single star, and says which module each value
          came from. Each source keeps:
        </p>
        <List>
          <li>
            <Code>source_id</Code>, the position, the parallax and the proper motion, each with its
            standard error, and their 10 correlations. Positions are at epoch J2017.5.
          </li>
          <li>G, BP, RP and RVS magnitudes, the radial velocity and RUWE.</li>
          <li>
            ESA's tentative parallax zero-point for the source. Subtract it from the parallax before
            computing a distance: uncorrected, a distance of 1 kpc comes out about 5% too long.
          </li>
          <li>
            ESA's warnings of unreliable astrometry and unreliable G photometry, and which module
            supplied each value.
          </li>
          <li>
            <Code>dr3_source_id</Code>, the source's probable DR3 match, from DR4's own cross-match.
          </li>
        </List>
        <p>Beside them, row for row, DR4's astrophysical parameters:</p>
        <List>
          <li>
            Temperature, surface gravity, metallicity, distance, extinction and radius from
            GSP-Phot, for about half the sources.
          </li>
          <li>Radius, luminosity, mass, age and evolutionary stage from FLAME, for fewer.</li>
          <li>Temperatures of ultracool dwarfs from ESP-UCD, and spectral types from ESP-ELS.</li>
          <li>
            ESA's preferred temperature, gravity, metallicity and extinction; the probabilities that
            the source is a star, a quasar or a galaxy; and whether it's among ESA's quasar and
            galaxy candidates.
          </li>
        </List>
        <p>
          These are estimates from stellar models and priors, not measurements. Their bounds are the
          16th and 84th percentiles, two sides that can differ, and ESA's preferred values and the
          class probabilities come with no uncertainty at all.
        </p>
        <p>
          Not hosted: the 793 million sources DR4 processed but left out of its main catalogue,
          mostly faint and with a position only or none, and the per-observation data and spectra,
          which ESA's archive serves.
        </p>
      </PageSection>

      <PageSection id="usage" title="How Arcosmos uses it">
        <p>
          Every source of either release is an object in the API. A designation such as{" "}
          <Code>Gaia DR3 5853498713190525696</Code> or <Code>Gaia DR4 5255978086921291648</Code>{" "}
          resolves like any other name:
        </p>
        <List>
          <li>
            About 14.5 million DR3 sources are linked through SIMBAD to a known object, and resolve
            to it, with everything the other catalogs say about it. A DR4 source whose DR3 match is
            one of them resolves to the same object, which lists DR3's and DR4's values side by
            side, each with its release, never blended.
          </li>
          <li>
            Any other source is read from the hosted files when asked for. DR4 is the default for
            these: a DR3 designation resolves to the DR4 source it probably is, which keeps the DR3
            designation among its names. About 17,000 DR3 sources whose match is ambiguous stay DR3
            objects, as do those DR4 has no match for.
          </li>
          <li>
            Such a source has Gaia's position with its error ellipse, parallax, proper motion,
            radial velocity, magnitudes and RUWE, but no other names or relations. A DR4 source is
            typed from its class probabilities: a star when its star probability is above 0.5, a
            galaxy when its quasar or galaxy probability is above 0.5 and ESA's candidate list for
            that class agrees.
          </li>
          <li>
            DR4's astrophysical parameters are listed as model estimates (
            <Code>radius_estimated</Code>, never <Code>radius</Code>), each naming the module it
            came from, with ESA's warnings as notes. The apps fall back on a model radius last,
            after any measured, published or estimated one.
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
          <Link to="/sources/vizier" hash="nearby-stars" className={LINK}>
            VizieR
          </Link>
          , make the 3D table that every nearby-star search runs on: the{" "}
          <strong className="font-semibold text-foreground">Gaia Catalogue of Nearby Stars</strong>{" "}
          (GCNS), out to about 100 parsecs, and the{" "}
          <strong className="font-semibold text-foreground">Fifth Catalogue of Nearby Stars</strong>{" "}
          (CNS5), every known star and brown dwarf within 25.
        </p>
        <p>
          DR3's sources can be searched by position, with bounds on G and parallax. DR4's can't yet.
        </p>
      </PageSection>

      <PageSection id="releases" title="Two releases, kept apart">
        <List>
          <li>
            DR4 numbered its sources afresh, so the same <Code>source_id</Code> can name different
            stars in DR3 and DR4. Each release is its own catalog, <Code>gaia-dr3</Code> and{" "}
            <Code>gaia-dr4</Code>, and every value says which it came from. Never match the two on a
            bare source ID.
          </li>
          <li>
            DR4's own cross-match links its sources to DR3's, and so to SIMBAD, from the start.
            Nearly 97% of the DR3 sources with a probable DR4 match keep their number in DR4, and
            Arcosmos keeps a table of the 54.6 million that DR4 renumbered.
          </li>
          <li>
            DR3's IDs stay in use for a while. SIMBAD took about two months to link Gaia DR2's IDs
            and over a year to link EDR3's, so the catalogs on these pages still name stars by their
            DR3 IDs.
          </li>
        </List>
      </PageSection>

      <PageSection id="api" title="In the API">
        <Endpoints items={ENDPOINTS} />
      </PageSection>

      <PageSection id="credit" title="Credit">
        <p>
          Cite the Gaia mission paper (Gaia Collaboration, Prusti et al. 2016, A&amp;A 595, A1) and
          the paper of the release you use: for DR3, Gaia Collaboration, Vallenari et al. 2023,
          A&amp;A 674, A1; for DR4, Gaia Collaboration, Brown &amp; Vallenari 2026, "Gaia Data
          Release 4: content and properties" (submitted). Gaia asks that work using its data also
          include this acknowledgement:
        </p>
        <Note as="blockquote">
          This work has made use of data from the European Space Agency (ESA) mission Gaia
          (https://www.cosmos.esa.int/gaia), processed by the Gaia Data Processing and Analysis
          Consortium (DPAC, https://www.cosmos.esa.int/web/gaia/dpac/consortium). Funding for the
          DPAC has been provided by national institutions, in particular the institutions
          participating in the Gaia Multilateral Agreement.
        </Note>
        <p>
          Every API response that draws on Gaia data lists the catalogs behind it in{" "}
          <Code>metadata.catalogs</Code>, each with its release and citation.
        </p>
      </PageSection>
    </SourcePage>
  );
}
