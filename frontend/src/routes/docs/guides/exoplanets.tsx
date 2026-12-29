import { Link, createFileRoute } from "@tanstack/react-router";
import { Answer, Example, GuidePage } from "#/components/docs/guides/GuidePage";
import { guideHead } from "#/components/docs/guides/guides";
import { PageSection } from "#/components/layout/ContentPage";
import { Code, List, Note } from "#/components/ui/prose";
import { LINK } from "#/components/ui/looks";

const TO = "/docs/guides/exoplanets";

export const Route = createFileRoute("/docs/guides/exoplanets")({
  head: () => guideHead(TO),
  component: Exoplanets,
});

// Trimmed from GET /exoplanets?distance_max=50 ly&radius_max=1.5 R_earth&sort=distance, 2026-12-05.
const PLANET = {
  name: "Proxima Cen b",
  object: {
    id: "9c5cd1bf-6412-4edc-9a0f-81b1e340ea7a",
    canonical_name: "Proxima Centauri b",
    object_type: "planet",
  },
  host: {
    name: "Proxima Cen",
    object: {
      id: "5f8e1019-8e42-4940-ab91-f22a66261b5f",
      canonical_name: "Proxima Centauri",
      object_type: "star",
    },
  },
  system_distance: {
    quantity: "distance",
    value: 1.30119,
    unit: "pc",
    uncertainty: { kind: "asymmetric", plus: 0.00034, minus: -0.00035 },
    reference: {
      bibcode: "2019AJ....158..138S",
      label: "TICv8",
      url: "https://ui.adsabs.harvard.edu/abs/2019AJ....158..138S/abstract",
    },
    source: { catalog: "nasa-exoplanet-archive", release: "2026-11-11", record: "Proxima Cen b" },
  },
  measurements: [
    {
      quantity: "orbital_period",
      value: 11.18465,
      unit: "d",
      uncertainty: { kind: "asymmetric", plus: 0.00053, minus: -0.00053 },
      reference: {
        bibcode: "2025A&A...700A..11M",
        label: "Suárez Mascareño et al. 2025",
        url: "https://ui.adsabs.harvard.edu/abs/2025A&A...700A..11M/abstract",
      },
      source: { catalog: "nasa-exoplanet-archive", release: "2026-11-11", record: "Proxima Cen b" },
    },
    {
      quantity: "radius",
      value: 1.02,
      unit: "R_earth",
      uncertainty: null,
      reference: {
        label: "Calculated Value",
        url: "https://exoplanetarchive.ipac.caltech.edu/docs/pscp_calc.html",
      },
      source: { catalog: "nasa-exoplanet-archive", release: "2026-11-11", record: "Proxima Cen b" },
    },
  ],
};

function Exoplanets() {
  return (
    <GuidePage
      to={TO}
      lead={
        <p>
          The NASA Exoplanet Archive's confirmed planets are hosted in full and refreshed every
          month. Search them by distance, size, mass, orbit, temperature and insolation, list a
          star's planets, and compare every solution published for one, each value with its paper.
        </p>
      }
    >
      <PageSection id="search" title="Search the planets">
        <Example name="exoplanets" />
        <p>
          Every filter is optional, and a planet must pass each one given. Each takes a value with a
          unit:
        </p>
        <List>
          <li>
            <Code>distance_min</Code>, <Code>distance_max</Code>: the system's distance from the Sun
            as the archive gives it, in <Code>pc</Code> or <Code>ly</Code>.{" "}
            <Code>host_distance_min</Code>, <Code>host_distance_max</Code>: the star's distance as
            the API derives it, which is better near the Sun (see{" "}
            <a href="#distance" className={LINK}>
              How far a planet is
            </a>
            ).
          </li>
          <li>
            <Code>radius_min</Code>, <Code>radius_max</Code> (<Code>R_earth</Code>,{" "}
            <Code>R_jup</Code>) and <Code>mass_min</Code>, <Code>mass_max</Code> (
            <Code>M_earth</Code>, <Code>M_jup</Code>). <Code>mass_basis</Code> keeps a true mass, a
            minimum mass (M sin i) or one calculated from the radius.
          </li>
          <li>
            <Code>orbital_period_min</Code>, <Code>orbital_period_max</Code> (<Code>d</Code>,{" "}
            <Code>h</Code>, <Code>yr</Code>).
          </li>
          <li>
            <Code>equilibrium_temperature_min</Code>, <Code>_max</Code> (<Code>K</Code>) and{" "}
            <Code>insolation_flux_min</Code>, <Code>_max</Code> (<Code>S_earth</Code>, what Earth
            receives from the Sun).
          </li>
          <li>
            <Code>discovery_method</Code> (<Code>transit</Code>, <Code>radial_velocity</Code>,{" "}
            <Code>imaging</Code>, <Code>microlensing</Code> and others, comma-separated) and{" "}
            <Code>discovery_year_min</Code>, <Code>_max</Code>.
          </li>
        </List>
        <p>
          <Code>sort</Code> orders by <Code>distance</Code> (the default),{" "}
          <Code>host_distance</Code>, <Code>name</Code>, <Code>radius</Code>, <Code>mass</Code>,{" "}
          <Code>orbital_period</Code>, <Code>equilibrium_temperature</Code>,{" "}
          <Code>insolation_flux</Code> or <Code>discovery_year</Code>, and <Code>order</Code> by{" "}
          <Code>asc</Code> or <Code>desc</Code>. Planets without the value come last.
        </p>
        <p>
          A planet's values are the archive's composite ones: the value of each parameter it
          prefers, which may come from different papers. Each names its paper in{" "}
          <Code>reference</Code>.
        </p>
        <Answer value={PLANET} caption="The first planet, trimmed to two of its measurements" />
      </PageSection>

      <PageSection id="distance" title="How far a planet is">
        <p>
          A planet has two distances. <Code>system_distance</Code> is the archive's, as published.
          For most stars it comes from the TESS Input Catalog, and for some it is far off: the
          archive puts Lalande 21185 (GJ 411) at 5.68 pc, where its parallax gives 2.55.{" "}
          <Code>host_distance</Code> is derived by the API for the star, from SIMBAD's parallax for
          most of them. It carries its uncertainty, its <Code>method</Code> and the measurement it
          came from, in <Code>inputs</Code>.
        </p>
        <Example
          name="nearbyExoplanets"
          caption="The planets within 10 light-years, by their stars' derived distances."
        />
        <p>
          Where no catalog has a parallax at least 5 times its error, <Code>host_distance</Code> is
          the archive's own distance, with the method <Code>published_distance</Code>. For some of
          those stars, all of them over 100 pc away, <Code>{"GET /objects/{identifier}"}</Code>{" "}
          gives another distance, from Gaia DR4's parallax, which the search doesn't read. A star
          with no distance at all has a null one, which no <Code>host_distance</Code> bound passes.
        </p>
      </PageSection>

      <PageSection id="limits" title="Limits and calculated values">
        <p>
          A bound compares the published value; its uncertainty isn't considered. A value that is
          only a limit counts toward a bound it settles: an upper limit can meet a <Code>_max</Code>
          , never a <Code>_min</Code>, and a lower limit the reverse.
        </p>
        <p>
          The archive calculates some values itself, and marks them with the reference "Calculated
          Value". Proxima Cen b has never been seen to transit its star, so its radius of 1.02 R⊕
          above is one the archive calculated from its mass, and it passes{" "}
          <Code>radius_max=1.5 R_earth</Code> on that. With <Code>calculated=exclude</Code>, a
          calculated value never meets a bound:
        </p>
        <Example
          name="temperate"
          caption="Small planets that receive between a quarter of Earth's sunlight and twice it, with no calculated values, the least lit first."
        />
      </PageSection>

      <PageSection id="planets" title="A star's planets">
        <p>
          <Code>GET /objects/{"{identifier}"}/planets</Code> lists the planets that orbit an object,
          each with its measurements. A planet is an object too, so its name works anywhere a star's
          does: <Code>TRAPPIST-1 e</Code>, <Code>51 Peg b</Code>.
        </p>
        <Example name="planets" />
      </PageSection>

      <PageSection id="solutions" title="Every published solution">
        <p>
          The composite values pick one paper's value for each parameter. To compare the papers
          themselves, <Code>GET /objects/{"{identifier}"}/solutions</Code> lists every parameter set
          the archive holds for a planet or a host star, each from one paper, with the one the
          archive takes as its default marked.
        </p>
        <Example name="solutions" />
      </PageSection>

      <PageSection id="system" title="A whole system in one call">
        <p>
          <Code>GET /objects/{"{identifier}"}/system</Code> gives a star's system: its stars, each
          with its measurements and planets, and any planets that orbit the system as a whole. Name
          a planet and you get its star's system. It's what the{" "}
          <Link to="/systems/$slug" params={{ slug: "trappist-1" }} className={LINK}>
            system viewer
          </Link>{" "}
          draws from.
        </p>
        <Example name="system" />
        <Note>
          The archive and Arcosmos are refreshed once a month, so a planet announced this week may
          not be here yet. Each answer's <Code>metadata.catalogs</Code> gives the release it was
          read from, and the archive's acknowledgement to use when you publish.{" "}
          <Link to="/sources/nasa-exoplanet-archive" className={LINK}>
            About the archive
          </Link>
          .
        </Note>
      </PageSection>
    </GuidePage>
  );
}
