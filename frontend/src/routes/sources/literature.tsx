import { createFileRoute, Link } from "@tanstack/react-router";
import { SIZES_HOME } from "#/components/apps/sizes/examples";
import { Endpoints, SourcePage, type Endpoint, type Fact } from "#/components/sources/SourcePage";
import { pageHead, siteUrl } from "#/lib/site";
import { sourceGraph } from "#/lib/structured-data";
import { LITERATURE_STARS } from "#/components/sources/literature-stars";
import { PageSection } from "#/components/layout/ContentPage";
import { Code, List, ExternalLink } from "#/components/ui/prose";
import { LINK } from "#/components/ui/looks";

export const Route = createFileRoute("/sources/literature")({
  head: () =>
    pageHead({
      title: "Literature compilation | Data sources | Arcosmos",
      description:
        "Arcosmos's literature compilation: sizes, distances, temperatures and luminosities of famous supergiants, hypergiants and white dwarfs that the catalogs miss, each copied by hand from its paper and cited.",
      canonical: siteUrl("/sources/literature"),
      structuredData: sourceGraph("/sources/literature"),
    }),
  component: LiteraturePage,
});

const FACTS: Fact[] = [
  { label: "Compiled by", value: "Arcosmos, from the papers cited for each value" },
  {
    label: "Covers",
    value: `${LITERATURE_STARS.length} stars so far, from hypergiants to white dwarfs`,
  },
  { label: "In Arcosmos", value: "Hosted in full, each change a new release" },
  { label: "Credit", value: "The paper given for each value" },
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
      <PageSection id="what" title="What it is">
        <p>
          The largest and most luminous stars are often the hardest to measure, and the hosted
          catalogs miss many of them. VY Canis Majoris's diameter was measured in a paper JMDC
          doesn't hold. μ Cephei has no usable parallax. Stephenson 2-18's size has only ever been
          inferred from its luminosity and temperature. And where the catalogs do hold a star, as
          they hold Betelgeuse and Antares, its size can rest on a dated parallax or a diameter
          measured in a molecular band.
        </p>
        <p>
          White dwarfs are missing for the opposite reason: they are too small. No one has measured
          one's angular diameter, and Gaia's models have none among them, so they make Sirius B at
          least twelve times as wide as it is. Its radius here comes from its spectrum, its
          brightness and its distance.
        </p>
        <p>
          Close pairs are here too. The catalogs see Capella's two giants, or Algol's three stars,
          as one point of light, and take them for one larger star. Papers that resolved them give
          each star's own size. The values here are for the larger of Capella's giants, and for
          Algol A, the brightest of its three. Alpha Centauri's two stars have the parallax measured
          from their orbit, more precise than the catalogs'.
        </p>
        <p>
          And a catalog can copy a value wrongly. JMDC gives the errors of one paper's 16 stars 10
          to 100 times too small, so Arcosmos leaves those rows out of its radii, and lists 13 of
          the stars here with the paper's own errors.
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
          {LITERATURE_STARS.map((star) => (
            <li key={star.q}>
              <Link to="/apps/lookup" search={{ q: star.q }} className={LINK}>
                {star.name}
              </Link>
            </li>
          ))}
        </ul>
      </PageSection>

      <PageSection id="rules" title="How values are chosen">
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
          Where papers disagree, the order the file lists a star's values in is the decision. For
          its diameter, its distance, its luminosity and temperature, and its published radius,
          Arcosmos uses the first value it can, not the most precise. Each star's values are put in
          order by these rules, each deciding only where those before it don't:
        </p>
        <List ordered>
          <li>
            Not superseded. A value replaced by a later measurement with better data, revised by its
            authors, or shown wrong by a later paper never comes first. It stays listed, with a note
            saying why.
          </li>
          <li>
            The more direct method. A distance from a parallax, or from the parallaxes of a
            cluster's members, comes before one from the star's motion or brightness, or from
            comparing it with another star. A temperature fitted to a spectrum comes before one
            assumed.
          </li>
          <li>Published papers before preprints. Loading checks this one.</li>
          <li>Values that assume the star's adopted distance before those that assume another.</li>
          <li>The more precise.</li>
          <li>The newer.</li>
        </List>
        <p>
          A new paper comes first only where the rules put it first: newer data wins as a better
          measurement, not for being newer. Stephenson 2-18's radius is computed from Fok et al.
          (2012), about 2,150 R☉. A 2026 preprint would give about 1,840 R☉, and waits until it is
          published.
        </p>
        <p>
          Loading checks every value: a known quantity, an accepted unit, positive errors and a
          well-formed bibcode. Each change to the file is a new release, named for its date and
          checksum, so a result always says which version of the compilation it used.
        </p>
      </PageSection>

      <PageSection id="usage" title="How Arcosmos uses it">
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
            So do its distances. VY Canis Majoris's radius is computed at 1.17 kpc, the mean of its
            two maser parallaxes, which the file lists before either.
          </li>
          <li>
            Where no diameter can be placed, a luminosity and a temperature from one paper give the
            radius by the Stefan–Boltzmann law, as for Stephenson 2-18. It's labeled as inferred.
          </li>
          <li>
            μ Cephei has no distance on purpose. Its membership of the Cep OB2 association is
            disputed, so it shows its first published radius, 972 ± 228 R☉ (Montargès et al. 2019),
            rather than one computed at a guessed distance. That radius assumes about 641 pc, and
            its page says so, since Gaia's parallax puts the star at another distance.
          </li>
          <li>
            Betelgeuse's radius is computed at the parallax of MacLeod et al. (2025), 5.8 ± 0.4 mas,
            from Hipparcos and radio positions fitted with its companion. The parallaxes before it,
            from 4.5 to 6.6 mas, would make it anywhere from about 700 to 1,010 R☉.
          </li>
          <li>
            Antares keeps Hipparcos's parallax, 5.89 ± 1.00 mas: Gaia measured none, and the groups
            in Upper Scorpius named after it took it in by its place on the sky, not its own
            parallax. Its diameter is a K-band continuum one, in place of the catalogs' 800 nm
            diameter, which its molecular layers enlarge.
          </li>
        </List>
        <p>
          Four stars whose SIMBAD names are only designations go by the names astronomers use:
          Westerlund 1-26 (otherwise 2MASS J16470540-4550367), Stephenson 2-18, WOH G64 and HR 5171
          A (otherwise HD 119796). μ Cephei goes by the Garnet Star, the name the IAU approved for
          it in 2024, rather than Erakis, an older name SIMBAD also lists. Other familiar names,
          such as St2-18 for Stephenson 2-18, resolve to the star without renaming it.
        </p>
        <p>
          Those names aren't part of the compilation. Arcosmos keeps them in a list of their own,
          also written by hand: the names people know objects by, where SIMBAD lacks them or spells
          them otherwise. It names nearby stars (Lalande 21185 for SIMBAD's LAL 21185, Lacaille 9352
          rather than GJ 887), X-ray binaries (Cygnus X-1), nebulae and galaxies (the Crab Nebula,
          the Sombrero Galaxy), and gives names SIMBAD doesn't list, such as Tabby's Star.
        </p>
        <p>
          The{" "}
          <Link {...SIZES_HOME} className={LINK}>
            Size comparison
          </Link>{" "}
          and the{" "}
          <Link to="/apps/lookup" search={{ q: "Stephenson 2-18" }} className={LINK}>
            Object lookup
          </Link>{" "}
          show these radii, and say how each was found.
        </p>
      </PageSection>

      <PageSection id="api" title="In the API">
        <Endpoints items={ENDPOINTS} />
      </PageSection>

      <PageSection id="credit" title="Credit">
        <p>
          Cite the paper given for each value. Its bibcode is in the value's reference, and leads to
          the paper on NASA ADS.
        </p>
        <p>
          Every API response that draws on the compilation names it in{" "}
          <Code>metadata.catalogs</Code>, with its release.
        </p>
      </PageSection>
    </SourcePage>
  );
}
