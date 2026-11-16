import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Code,
  Credit,
  Endpoints,
  List,
  Section,
  SourcePage,
  type Endpoint,
  type Fact,
} from "#/components/sources/SourcePage";

export const Route = createFileRoute("/sources/gaia")({
  head: () => ({
    meta: [
      { title: "Gaia | Data sources | Arcosmos" },
      {
        name: "description",
        content:
          "How Arcosmos uses ESA's Gaia mission: Gaia astrometry and photometry for nearby stars today, Gaia DR3 source IDs for cross-matching, and every Gaia source hosted from DR4.",
      },
    ],
  }),
  component: GaiaPage,
});

const FACTS: Fact[] = [
  {
    label: "Operated by",
    value: "European Space Agency, processed by the Gaia DPAC consortium",
  },
  { label: "Covers", value: "About 1.8 billion sources across the whole sky" },
  { label: "Current release", value: "DR3, published June 2022. DR4 is due December 2026." },
  {
    label: "In Arcosmos",
    value: "Through two hosted nearby-star catalogs today. Every source from DR4.",
  },
];

const ENDPOINTS: Endpoint[] = [
  {
    path: "/stars",
    does: "Search nearby stars by Gaia G magnitude, BP−RP color, absolute G magnitude and parallax precision.",
  },
  {
    path: "/objects/{identifier}/nearby",
    does: "Stars within a 3D radius of a star. Beyond 25 parsecs, positions and parallaxes come from GCNS.",
  },
  {
    path: "/objects/{identifier}",
    does: "Resolves Gaia DR3 designations, and lists GCNS's Gaia astrometry and photometry among the object's measurements.",
  },
];

function GaiaPage() {
  return (
    <SourcePage
      name="Gaia"
      summary="ESA's Gaia mission measured the position, distance, motion and brightness of about 1.8 billion stars and other sources. It is the backbone of modern stellar astronomy, and the other catalogs on these pages all identify stars by their Gaia source IDs."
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

      <Section id="usage" title="How Arcosmos uses it">
        <p>
          Today, Gaia measurements reach the API through two hosted catalogs built on Gaia data,
          both loaded from{" "}
          <Link
            to="/sources/vizier"
            className="text-nebula-soft underline-offset-4 hover:underline"
          >
            VizieR
          </Link>
          :
        </p>
        <List>
          <li>
            The{" "}
            <strong className="font-medium text-foreground">Gaia Catalogue of Nearby Stars</strong>{" "}
            (GCNS), the Gaia Collaboration's list of sources within about 100 parsecs of the Sun.
          </li>
          <li>
            The{" "}
            <strong className="font-medium text-foreground">Fifth Catalogue of Nearby Stars</strong>{" "}
            (CNS5), every known star and brown dwarf within 25 parsecs, compiled mostly from Gaia.
          </li>
        </List>
        <p>
          Together they give Gaia positions, parallaxes, proper motions and G, BP and RP magnitudes
          for the Sun's neighborhood, and they power every nearby-star search.
        </p>
        <p>
          Gaia DR3 source IDs also tie catalogs together. When the NASA Exoplanet Archive, CNS5,
          GCNS or SIMBAD name the same Gaia source, Arcosmos treats their records as one object, and
          a Gaia DR3 designation resolves like any other name.
        </p>
      </Section>

      <Section id="dr4" title="Every source, from DR4">
        <p>
          With DR4, Arcosmos will host every Gaia source on its own storage, so a search never waits
          on ESA's archive. Each source keeps the columns most queries need, with the types Gaia
          publishes:
        </p>
        <List>
          <li>
            <Code>source_id</Code>, the position, the parallax and the proper motion, each with its
            standard error.
          </li>
          <li>
            The 10 correlations between those five parameters, without which a position can't be
            carried to another epoch correctly.
          </li>
          <li>G, BP and RP magnitudes.</li>
          <li>
            RUWE, the astrometric quality indicator, and which parameters were solved, which says
            whether a parallax was measured at all.
          </li>
        </List>
        <p>
          Gaia's other columns will be fetched from ESA's archive when asked for, then cached. Cone
          searches will include Gaia sources once the subset is loaded. They don't yet.
        </p>
        <p>
          The pipeline runs on a few DR3 tiles today. The full load waits for DR4 because DR4 has
          its own list of sources: a DR3 <Code>source_id</Code> isn't guaranteed to name the same
          star in DR4. So each release is kept separate under its own name, such as{" "}
          <Code>gaia-dr3</Code>, and a value always says which release it came from.
        </p>
      </Section>

      <Section id="api" title="In the API">
        <Endpoints items={ENDPOINTS} />
      </Section>

      <Section id="credit" title="Credit">
        <p>Gaia asks that work using its data include this acknowledgement:</p>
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
