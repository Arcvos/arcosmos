import { Link, createFileRoute } from "@tanstack/react-router";
import { Answer, Example, GuidePage } from "#/components/docs/guides/GuidePage";
import { guideHead } from "#/components/docs/guides/guides";
import { PageSection } from "#/components/layout/ContentPage";
import { Code, List, Note } from "#/components/ui/prose";
import { LINK } from "#/components/ui/looks";

const TO = "/docs/guides/gaia";

export const Route = createFileRoute("/docs/guides/gaia")({
  head: () => guideHead(TO),
  component: Gaia,
});

// From GET /objects/Gaia DR3 4057481992816393600, 2026-12-05: three of its 19 measurements.
const MODEL_VALUES = [
  {
    quantity: "parallax",
    value: 0.6764456146825201,
    unit: "mas",
    uncertainty: { kind: "symmetric", value: 0.37069914 },
    basis: "all_source_astrometry",
    note: "Subtract parallax_zero_point before computing a distance.",
    source: { catalog: "gaia-dr4", release: "dr4-v1", record: "4057481992816393600" },
  },
  {
    quantity: "parallax_zero_point",
    value: -0.020675356876055196,
    unit: "mas",
    uncertainty: null,
    note: "ESA's tentative parallax zero-point for this source (tentative_parallax_bias): the corrected parallax is parallax - parallax_zero_point.",
    source: { catalog: "gaia-dr4", release: "dr4-v1", record: "4057481992816393600" },
  },
  {
    quantity: "radius_estimated",
    value: 2.8347,
    unit: "R_sun",
    uncertainty: { kind: "percentiles", p16: 2.3698, p84: 3.7506 },
    basis: "GSP-Phot (MARCS library)",
    note: "A model estimate from GSP-Phot, fitted to the BP/RP spectrum, parallax and photometry: the median, with its 16th and 84th percentiles.",
    source: { catalog: "gaia-dr4", release: "dr4-v1", record: "4057481992816393600" },
  },
];

function Gaia() {
  return (
    <GuidePage
      to={TO}
      lead={
        <p>
          Arcosmos hosts every source of Gaia DR3 and Gaia DR4, ESA's maps of the Milky Way: about
          1.8 and 2.0 billion stars, galaxies and quasars. Any of them is an object you can request
          by its Gaia id, with its full record, and Gaia DR3 can be searched by position, magnitude
          and parallax.
        </p>
      }
    >
      <PageSection id="by-id" title="Any source by its id">
        <p>
          <Code>Gaia DR3 {"<source_id>"}</Code> and <Code>Gaia DR4 {"<source_id>"}</Code> resolve
          wherever a name does. A source that SIMBAD or another hosted catalog names is that object:{" "}
          <Code>Gaia DR3 5853498713190525696</Code> is Proxima Centauri. Any other source is an
          object of its own, with an id computed from its source id, which works in every route:
        </p>
        <Example name="gaiaSource" />
        <p>
          Its values are Gaia's: the position with its error ellipse, parallax, proper motion,
          radial velocity, the G, BP and RP magnitudes and RUWE, and from DR4 its astrophysical
          parameters and class probabilities. It has no relations, members or planets, so those
          routes answer with empty lists.
        </p>
      </PageSection>

      <PageSection id="dr3-and-dr4" title="DR3 and DR4 are different catalogs">
        <p>
          DR4 numbered its sources afresh, so the same number can name different sources in the two
          releases. Never join DR3 and DR4 on a bare <Code>source_id</Code>: use the designations,
          which name their release.
        </p>
        <List>
          <li>
            DR4's own cross-match to DR3 links the two. A DR3 id that no stored object answers to
            resolves to the DR4 source it probably is, and lists both designations, as the example
            above does: <Code>metadata.resolution.matched_by</Code> is{" "}
            <Code>dr3_neighbourhood</Code>.
          </li>
          <li>
            Where DR4 has no clear counterpart, as for about 17,000 DR3 sources it split
            ambiguously, the DR3 source stays a DR3 object.
          </li>
          <li>
            A stored object with a DR3 id, such as Proxima Centauri, lists its DR4 designation,
            record and measurements beside DR3's.
          </li>
        </List>
      </PageSection>

      <PageSection id="record" title="The full record">
        <p>
          <Code>GET /catalogs/gaia-dr4/records/{"{source_id}"}</Code> gives a source's row as Gaia
          published it: 98 columns of <Code>gaia_source</Code> and its astrophysical parameters,
          each with Gaia's own name, its unit and a description. <Code>gaia-dr3</Code> gives DR3's
          32 columns.
        </p>
        <Example name="gaiaRecord" />
      </PageSection>

      <PageSection id="model-estimates" title="Model estimates">
        <p>
          DR4's temperatures, radii, masses, distances and ages are estimates from models fitted to
          each source's spectrum, parallax and photometry, not measurements. Each is named for that
          (<Code>radius_estimated</Code>, never <Code>radius</Code>), its <Code>basis</Code> names
          the pipeline (GSP-Phot, FLAME, ESP-UCD), and its uncertainty is the 16th and 84th
          percentiles ESA gives.
        </p>
        <Answer value={MODEL_VALUES} caption="A parallax, its zero-point, and a model radius" />
        <Note>
          Subtract <Code>parallax_zero_point</Code>, ESA's tentative zero-point for the source, from
          its parallax before computing a distance. Notes carry ESA's flags where it marks a
          source's astrometry or photometry as unreliable.
        </Note>
      </PageSection>

      <PageSection id="cone" title="Search Gaia by position">
        <p>
          <Code>GET /catalogs/gaia-dr3/cone</Code> lists Gaia DR3's sources within a radius of up to
          1 deg, with optional bounds: <Code>g_mag_min</Code>, <Code>g_mag_max</Code>,{" "}
          <Code>parallax_min</Code>, <Code>parallax_max</Code> and{" "}
          <Code>parallax_over_error_min</Code>. A parallax bound searches in depth:{" "}
          <Code>parallax_min=1 mas</Code> keeps the sources nearer than about 1 kpc. Each row has
          Gaia's values, its separation from the center, and the object it links to. Around Proxima
          Centauri:
        </p>
        <Example name="gaiaCone" />
        <Note>
          A cone can hold hundreds of thousands of sources, so rows come in the order they're
          stored, along the sky, not nearest first. A page can hold fewer rows than{" "}
          <Code>limit</Code>, even none, and still have a <Code>next_cursor</Code>: follow it until
          it's null, as the SDKs do when you iterate. Positions are at Gaia DR3's epoch, J2016, so
          Proxima Centauri is a minute of arc from its J2000 place.
        </Note>
      </PageSection>

      <PageSection id="license" title="License">
        <p>
          Gaia's data are under CC BY-NC 3.0 IGO. Credit them as each answer's{" "}
          <Code>metadata.catalogs</Code> says, and ask ESA before using them commercially.{" "}
          <Link to="/sources/gaia" className={LINK}>
            About Gaia in Arcosmos
          </Link>
          .
        </p>
      </PageSection>
    </GuidePage>
  );
}
