import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Code,
  Endpoints,
  ExternalLink,
  LINK_CLASS,
  List,
  Section,
  SourcePage,
  type Endpoint,
  type Fact,
} from "#/components/sources/SourcePage";
import { pageHead, siteUrl } from "#/lib/site";
import { sourceGraph } from "#/lib/structured-data";

export const Route = createFileRoute("/sources/literature")({
  head: () =>
    pageHead({
      title: "Literature compilation | Data sources | Arcosmos",
      description:
        "Arcosmos's literature compilation: diameters, distances, temperatures and luminosities of famous supergiants and hypergiants that the catalogs miss, each copied by hand from its paper and cited.",
      canonical: siteUrl("/sources/literature"),
      structuredData: sourceGraph("/sources/literature"),
    }),
  component: LiteraturePage,
});

const FACTS: Fact[] = [
  { label: "Compiled by", value: "Arcosmos, from the papers cited for each value" },
  { label: "Covers", value: "13 famous supergiants and hypergiants so far" },
  { label: "In Arcosmos", value: "Hosted in full, each change a new release" },
  { label: "Credit", value: "The paper given for each value" },
];

/** The compilation's stars, as shown, and the name the lookup is asked for. */
const STARS: { name: string; q: string }[] = [
  { name: "VY Canis Majoris", q: "VY CMa" },
  { name: "NML Cygni", q: "NML Cyg" },
  { name: "S Persei", q: "S Per" },
  { name: "UY Scuti", q: "UY Sct" },
  { name: "KY Cygni", q: "KY Cyg" },
  { name: "Westerlund 1-26", q: "Westerlund 1-26" },
  { name: "Stephenson 2-18", q: "Stephenson 2-18" },
  { name: "WOH G64", q: "WOH G64" },
  { name: "Alnilam", q: "Alnilam" },
  { name: "μ Cephei", q: "mu Cep" },
  { name: "RW Cephei", q: "RW Cep" },
  { name: "ρ Cassiopeiae", q: "rho Cas" },
  { name: "The Pistol Star", q: "Pistol Star" },
];

const ENDPOINTS: Endpoint[] = [
  {
    path: "/objects/{identifier}",
    does: "A star's values from the compilation among its measurements, each with its paper, and the radius derived from them.",
  },
  {
    path: "/catalogs/literature/records/{star}",
    does: "Every value the compilation holds for a star, as copied from the papers, with their notes.",
  },
  {
    path: "/catalogs/literature",
    does: "The compilation's current release and the documentation of its columns.",
  },
];

function LiteraturePage() {
  return (
    <SourcePage
      name="Literature compilation"
      summary="Some of the stars people look up most are ones the catalogs can't place. Arcosmos keeps a small compilation of published values for them, each copied by hand from its paper, with the paper cited."
      facts={FACTS}
    >
      <Section id="what" title="What it is">
        <p>
          The largest and most luminous stars are often the hardest to measure, and the hosted
          catalogs miss many of them. VY Canis Majoris's diameter was measured in a paper JMDC
          doesn't hold. μ Cephei has no usable parallax. Stephenson 2-18's size has only ever been
          inferred from its luminosity and temperature.
        </p>
        <p>
          So Arcosmos compiles values for them from the papers themselves: measured angular
          diameters, parallaxes of masers measured by radio interferometry, distances from cluster
          and association membership, effective temperatures, luminosities and published radii. Each
          value names its paper by its{" "}
          <ExternalLink href="https://ui.adsabs.harvard.edu/">NASA ADS</ExternalLink> bibcode.
        </p>
        <p>The stars it holds so far:</p>
        <ul className="grid gap-x-6 gap-y-2 sm:grid-cols-3">
          {STARS.map((star) => (
            <li key={star.q}>
              <Link to="/apps/lookup" search={{ q: star.q }} className={LINK_CLASS}>
                {star.name}
              </Link>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="rules" title="How values are chosen">
        <p>
          The compilation is a file in Arcosmos's code, reviewed like code, and its header sets the
          rules for every entry:
        </p>
        <List>
          <li>
            A value is copied exactly as the paper gives it, in its unit, with its error. A value
            without an error is one the paper gave none for.
          </li>
          <li>
            Inputs come before conclusions. A measured diameter and a distance let the API compute
            the radius, and compute it again when a better distance comes. The paper's own radius is
            added too, so the two can be compared.
          </li>
          <li>
            For red supergiants, diameters measured in the near-infrared continuum, or
            Rosseland-mean diameters, are preferred. In broad or molecular bands these stars look
            much larger, because those bands see the layers of gas around the star, not its surface.
            Each diameter names its band and method.
          </li>
          <li>
            A luminosity or radius depends on the distance its paper assumed, and its note says
            which.
          </li>
          <li>
            Each value was read in the paper itself. Values that couldn't be confirmed there, or
            would have had to be converted, were left out. Preprints are allowed, and marked as
            such.
          </li>
        </List>
        <p>
          Loading checks every value: a known quantity, an accepted unit, positive errors and a
          well-formed bibcode. Each change to the file is a new release, named for its date and
          checksum, so a result always says which version of the compilation it used.
        </p>
      </Section>

      <Section id="usage" title="How Arcosmos uses it">
        <p>
          Each star is linked to its object by its SIMBAD name, and its values appear among the
          object's measurements, each with its basis, note and paper. They also decide its radius:
        </p>
        <List>
          <li>
            A diameter from the compilation comes before any catalog's, even a more precise one,
            since it was chosen for that star.
          </li>
          <li>
            So do its distances. VY Canis Majoris's radius is computed at 1.17 kpc, the mean of two
            maser parallaxes, which is more precise than either alone.
          </li>
          <li>
            Where no diameter can be placed, a luminosity and a temperature from one paper give the
            radius by the Stefan–Boltzmann law, as for Stephenson 2-18. It's labeled as inferred.
          </li>
          <li>
            μ Cephei has no distance on purpose. Its membership of the Cep OB2 association is
            disputed, so it shows its first published radius, 972 ± 228 R☉ (Montargès et al. 2019),
            rather than one computed at a guessed distance.
          </li>
        </List>
        <p>
          Three stars whose SIMBAD names are only designations go by the names astronomers use:
          Westerlund 1-26 (otherwise 2MASS J16470540-4550367), Stephenson 2-18 and WOH G64. Other
          familiar names, such as the Garnet Star for μ Cephei, resolve to the star without renaming
          it.
        </p>
        <p>
          The{" "}
          <Link to="/apps/sizes" className={LINK_CLASS}>
            Size comparison
          </Link>{" "}
          and the{" "}
          <Link to="/apps/lookup" search={{ q: "Stephenson 2-18" }} className={LINK_CLASS}>
            Object lookup
          </Link>{" "}
          show these radii, and say how each was found.
        </p>
      </Section>

      <Section id="api" title="In the API">
        <Endpoints items={ENDPOINTS} />
      </Section>

      <Section id="credit" title="Credit">
        <p>
          Cite the paper given for each value. Its bibcode is in the value's reference, and leads to
          the paper on NASA ADS.
        </p>
        <p>
          Every API response that draws on the compilation names it in{" "}
          <Code>metadata.catalogs</Code>, with its release.
        </p>
      </Section>
    </SourcePage>
  );
}
