import { createFileRoute } from "@tanstack/react-router";
import { Endpoints, SourcePage, type Endpoint, type Fact } from "#/components/sources/SourcePage";
import { pageHead, siteUrl } from "#/lib/site";
import { sourceGraph } from "#/lib/structured-data";
import { PageSection } from "#/components/layout/ContentPage";
import { Code, ExternalLink, List, Note } from "#/components/ui/prose";

export const Route = createFileRoute("/sources/simbad")({
  head: () =>
    pageHead({
      title: "SIMBAD | Data sources | Arcosmos",
      description:
        "How Arcosmos uses SIMBAD, the CDS reference database for objects beyond the solar system: its objects, identifiers, types and hierarchy, hosted in full and kept in sync.",
      canonical: siteUrl("/sources/simbad"),
      structuredData: sourceGraph("/sources/simbad"),
    }),
  component: SimbadPage,
});

/** The public repository, whose code is how the SIMBAD-derived database is offered. */
const CODE = "https://github.com/Arcvos/arcosmos/tree/master";

const FACTS: Fact[] = [
  { label: "Operated by", value: "CDS, the Strasbourg Astronomical Data Center" },
  { label: "Covers", value: "About 22 million objects and 70 million identifiers" },
  { label: "In Arcosmos", value: "Hosted in full: objects, identifiers, types and hierarchy" },
  { label: "License", value: "Open Database License (ODbL 1.0)" },
];

const ENDPOINTS: Endpoint[] = [
  {
    path: "/objects/{identifier}",
    does: "Resolves any SIMBAD identifier to one object, with SIMBAD's basic data among its measurements.",
  },
  { method: "POST", path: "/objects/resolve", does: "Resolves up to 100 names in one call." },
  {
    path: "/names",
    does: "Completes a name as it's typed, for search boxes, the most cited objects first.",
  },
  {
    path: "/objects/{identifier}/classifications",
    does: "Every type SIMBAD assigns the object, with where each came from.",
  },
  {
    path: "/types",
    does: "SIMBAD's object types, and how each maps to Arcosmos's canonical types.",
  },
  {
    path: "/objects/{identifier}/members",
    does: "The objects SIMBAD files under this one, such as a cluster's stars, with membership and reference.",
  },
  {
    path: "/objects/{identifier}/parents",
    does: "The objects this one belongs to, such as a planet's star or a star's cluster.",
  },
  {
    path: "/sky/cone",
    does: "Objects within an angle of a point, nearest first, on SIMBAD's positions.",
  },
  {
    path: "/objects/{identifier}/system",
    does: "A star's whole system, with its stars grouped by SIMBAD's hierarchy.",
  },
];

function SimbadPage() {
  return (
    <SourcePage
      name="SIMBAD"
      summary="SIMBAD is the reference database of names for objects beyond the solar system. Arcosmos hosts its objects, identifiers, types and hierarchy, and uses them to turn any name into one object."
      homepage={{ href: "https://simbad.cds.unistra.fr/simbad/", label: "SIMBAD at CDS" }}
      facts={FACTS}
    >
      <PageSection id="what" title="What it is">
        <p>
          SIMBAD, the Set of Identifications, Measurements and Bibliography for Astronomical Data,
          is maintained by astronomers at CDS who read the literature and cross-identify objects
          across it. One SIMBAD record gathers every name an object goes by: Proxima Centauri is
          also alf Cen C, V645 Cen, GJ 551 and HIP 70890.
        </p>
        <p>
          Each object also carries basic data, each value with its error and the paper it came from:
          an ICRS position, proper motion, parallax, radial velocity, spectral type, and its object
          type, such as a star, a brown dwarf or a galaxy. Objects are linked into a hierarchy, so a
          planet points to its star and a star to its cluster.
        </p>
      </PageSection>

      <PageSection id="usage" title="How Arcosmos uses it">
        <p>
          SIMBAD offers no bulk download, so Arcosmos harvests its TAP service: once in full, then
          only what has changed. Each update fetches the objects SIMBAD has modified since the last
          one, and compares object counts range by range to catch objects deleted or merged
          upstream. A release is named for the date of SIMBAD's newest change, such as{" "}
          <Code>2026-10-14</Code>.
        </p>
        <p>
          Arcosmos hosts five of SIMBAD's tables, with column names, units, errors and quality codes
          as published:
        </p>
        <List>
          <li>Basic data, one row per object.</li>
          <li>Identifiers, every name of every object.</li>
          <li>Object types, every type SIMBAD assigns an object, and where each came from.</li>
          <li>Hierarchy, the parent and child objects of each object.</li>
          <li>SIMBAD's vocabulary of object types and how they nest.</li>
        </List>
        <p>
          SIMBAD's identifiers drive name resolution. Names are matched on a normalized form, so
          case, spacing, Greek letters and constellation names don't matter:{" "}
          <Code>alpha Centauri</Code>, <Code>α Cen</Code> and <Code>alf Cen</Code> find the same
          star. Arcosmos object IDs are permanent. When SIMBAD merges two objects, the old ID keeps
          working and resolves to the one that remains.
        </p>
        <p>
          SIMBAD also counts the papers that cite each object. Resolution uses the count, and so do
          the suggestions and completions offered for a name:
        </p>
        <List>
          <li>
            When a name fits several objects and one is cited at least ten times as often, that one
            wins: <Code>M 87</Code> is the galaxy, in about 8,000 papers, not the variable star in
            4. Closer calls stay ambiguous, and the API lists the candidates.
          </li>
          <li>
            A misspelled name such as <Code>Betelguese</Code> finds nothing, but comes back with
            suggestions of names that look like it, Betelgeuse first.
          </li>
          <li>
            Search boxes can complete a name as it's typed, with well-known objects first:{" "}
            <Code>Pro</Code> offers Procyon and Proxima Centauri before obscure names.
          </li>
        </List>
        <p>
          SIMBAD's positions are also the basis of cone search, indexed with SIMBAD's own HEALPix
          pixel numbers. Positions are as published, at epoch J2000, with no proper motion applied.
        </p>
        <p>
          SIMBAD's measurement tables and bibliography aren't hosted. They're planned as on-demand
          fetches, as are names added to SIMBAD since the last update.
        </p>
      </PageSection>

      <PageSection id="api" title="In the API">
        <Endpoints items={ENDPOINTS} />
      </PageSection>

      <PageSection id="credit" title="Credit">
        <p>
          SIMBAD is published under the Open Database License (ODbL 1.0), which allows reuse with
          attribution. CDS asks that work using it include this acknowledgement:
        </p>
        <Note as="blockquote">
          This research has made use of the SIMBAD database, operated at CDS, Strasbourg, France
          (Wenger et al. 2000, A&amp;AS 143, 9).
        </Note>
        <p>
          Every API response that draws on SIMBAD names it in <Code>metadata.catalogs</Code>, with
          its release, license and citation.
        </p>
      </PageSection>

      <PageSection id="license" title="Our database, under the same license">
        <p>
          The license is share-alike: a public database made from SIMBAD's must be offered under it
          too. So the part of the Arcosmos database derived from SIMBAD is available under the{" "}
          <ExternalLink href="https://opendatacommons.org/licenses/odbl/1-0/">
            ODbL 1.0
          </ExternalLink>
          . That covers SIMBAD's tables as we host them, the names and identifiers that lead to each
          object, and the matches between SIMBAD and other catalogs.
        </p>
        <p>
          The ODbL lets a derived database be offered as the method that makes it (section 4.6).
          Ours is the code that builds it, free to download and run:
        </p>
        <List>
          <li>
            <ExternalLink href={`${CODE}/ingest`}>The ingest code</ExternalLink> harvests SIMBAD
            from CDS and matches it with the other catalogs. Its README says how to run it.
          </li>
          <li>
            <ExternalLink href={`${CODE}/db/migrations`}>The database's definition</ExternalLink>{" "}
            holds the rules for normalizing names.
          </li>
          <li>
            <ExternalLink href={`${CODE}/ingest/curated`}>What we add by hand</ExternalLink>: names
            people use that SIMBAD doesn't have, and values copied from papers.
          </li>
        </List>
      </PageSection>
    </SourcePage>
  );
}
