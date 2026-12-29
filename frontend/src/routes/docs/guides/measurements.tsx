import { NOMINAL_SOLAR_IRRADIANCE } from "@arcosmos/astronomy";
import { Link, createFileRoute } from "@tanstack/react-router";
import { Answer, Example, GuidePage } from "#/components/docs/guides/GuidePage";
import { guideHead } from "#/components/docs/guides/guides";
import { PageSection } from "#/components/layout/ContentPage";
import { Code, List, Note } from "#/components/ui/prose";
import { LINK } from "#/components/ui/looks";

const TO = "/docs/guides/measurements";

export const Route = createFileRoute("/docs/guides/measurements")({
  head: () => guideHead(TO),
  component: Measurements,
});

// One of Betelgeuse's measurements, from GET /objects/Betelgeuse, 2026-12-05.
const DIAMETER = {
  quantity: "angular_diameter_limb_darkened",
  value: 42.28,
  unit: "mas",
  uncertainty: { kind: "symmetric", value: 0.41 },
  basis: "optical interferometry, K",
  note: "power law for LD, see 1997A&A...327..199H with alpha=0.155.",
  reference: {
    bibcode: "2014A&A...572A..17M",
    url: "https://ui.adsabs.harvard.edu/abs/2014A%26A...572A..17M",
  },
  source: { catalog: "jmdc", release: "2026-11-19", record: "HD39801" },
};

const UNITS = [
  "deg",
  "arcmin",
  "mas",
  "mas/yr",
  "km/s",
  "km",
  "pc",
  "kpc",
  "AU",
  "d",
  "yr",
  "Gyr",
  "K",
  "mag",
  "dex",
  "R_earth",
  "M_earth",
  "M_jup",
  "R_sun",
  "M_sun",
  "L_sun",
  "W",
  "S_earth",
  "log10(L_sun)",
  "log10(cm/s^2)",
];

function Measurements() {
  return (
    <GuidePage
      to={TO}
      lead={
        <p>
          Every value the API gives is one catalog's, as it was published, with its unit, its
          uncertainty and its source. Values the API computes are kept apart, with how they were
          computed and from what. This guide shows how to read them, and how the SDKs turn them into
          quantities.
        </p>
      }
    >
      <PageSection id="measurement" title="A measurement">
        <p>
          An object's <Code>measurements</Code> list every value each catalog publishes for it. Each
          has:
        </p>
        <List>
          <li>
            <Code>quantity</Code>, what was measured: <Code>parallax</Code>,{" "}
            <Code>radial_velocity</Code>, <Code>effective_temperature</Code>,{" "}
            <Code>magnitude_gaia_g</Code>, <Code>spectral_type</Code> and so on.
          </li>
          <li>
            <Code>value</Code>, a number, or text for a label such as a spectral type, and{" "}
            <Code>unit</Code>, null for a plain number or a label.
          </li>
          <li>
            <Code>uncertainty</Code> and <Code>limit</Code>, below.
          </li>
          <li>
            Where the catalog gives them: <Code>basis</Code> (what the value is of, or how it was
            obtained), <Code>quality</Code> (SIMBAD's grade, A best to E worst), <Code>note</Code>{" "}
            and <Code>reference</Code>, the paper, with its bibcode and a link.
          </li>
          <li>
            <Code>source</Code>: the catalog, its release, and the record the value is from.
          </li>
        </List>
        <Answer value={DIAMETER} caption="One of Betelgeuse's measured angular diameters" />
        <p>
          Values are never converted, averaged or combined. SIMBAD's parallax and Hipparcos's are
          two measurements, even when they agree, and a value a catalog leaves empty is left out,
          never given as zero.
        </p>
      </PageSection>

      <PageSection id="uncertainties" title="Uncertainties, as published">
        <p>
          An uncertainty keeps the form its catalog gives it, in the value's unit, and is never
          rounded or dropped. Its <Code>kind</Code> says which form:
        </p>
        <List>
          <li>
            <Code>symmetric</Code>: <Code>value</Code>, one sigma either way.
          </li>
          <li>
            <Code>asymmetric</Code>: <Code>plus</Code> and <Code>minus</Code>, the upper and lower
            errors, with <Code>minus</Code> negative as the NASA Exoplanet Archive publishes it.
          </li>
          <li>
            <Code>percentiles</Code>: <Code>p16</Code> and <Code>p84</Code>, the 16th and 84th
            percentiles of a distribution whose median is the value, as Gaia DR4 gives its model
            estimates.
          </li>
          <li>
            <Code>error_ellipse</Code>: <Code>major</Code>, <Code>minor</Code> and{" "}
            <Code>angle_deg</Code> east of north, in its own <Code>unit</Code>, as SIMBAD and Gaia
            give a position or a proper motion.
          </li>
        </List>
        <p>
          It's null where the catalog gives none. A value whose <Code>limit</Code> is{" "}
          <Code>upper</Code> or <Code>lower</Code> is a bound, not a measurement: the true value is
          at most, or at least, that.
        </p>
      </PageSection>

      <PageSection id="units" title="Units">
        <p>Each unit is written one way, whichever catalog the value came from:</p>
        <p className="flex flex-wrap gap-x-3 gap-y-1">
          {UNITS.map((unit) => (
            <Code key={unit}>{unit}</Code>
          ))}
        </p>
        <p>
          <Code>S_earth</Code> is the flux Earth receives from the Sun, {NOMINAL_SOLAR_IRRADIANCE}{" "}
          W/m², and <Code>log10(…)</Code> the logarithm of a value in that unit, as catalogs give
          luminosities and surface gravities. A quantity you send takes the units its parameter
          lists in the{" "}
          <Link to="/docs/api" className={LINK}>
            API reference
          </Link>
          , such as <Code>ly</Code> beside <Code>pc</Code> for a distance.
        </p>
      </PageSection>

      <PageSection id="derived" title="Derived values">
        <p>
          A value the API computes from measurements is in <Code>derived</Code>, not among them,
          with the <Code>method</Code> used and the <Code>inputs</Code> it used, each as listed in
          the measurements. So far there are two. A star's <Code>radius</Code> is from the best
          evidence it has: a measured angular diameter and a parallax or distance first, then an
          estimated diameter, then a luminosity and a temperature from one paper. An estimated
          diameter isn't used for a star whose <Code>radius</Code> a paper publishes: take that one,
          from the measurements. An object's <Code>distance</Code> from the Sun, in parsecs, is from one parallax or published
          distance: the one its radius was computed at, where that came from an angular diameter.
          Find a value by its <Code>quantity</Code>, since an object may have either, both or
          neither. For the famous stars in Arcosmos's{" "}
          <Link to="/sources/literature" className={LINK}>
            literature compilation
          </Link>
          , as Betelgeuse is, its values come first, in the order its rules set where papers
          disagree.
        </p>
        <Example name="derived" />
        <p>
          The uncertainty is carried through from the inputs to first order, and the value is given
          in full: round it to its uncertainty when you show it.
        </p>
      </PageSection>

      <PageSection id="sdks" title="Quantities in the SDKs">
        <p>
          The SDKs return the JSON as it was sent, and turn a value into a quantity on request.{" "}
          <Code>quantity(m)</Code> keeps the uncertainty in its published form, and{" "}
          <Code>.to(unit)</Code> converts the value and its uncertainty together. In Python it gives
          an Astropy Quantity, with the uncertainty beside it, since a Quantity holds none.
        </p>
        <Example name="quantity" />
        <Note>
          Between a logarithm and its unit, such as <Code>log10(L_sun)</Code> and <Code>L_sun</Code>
          , the conversion isn't linear, so each end of the error is converted: a symmetric error
          becomes an asymmetric one, exactly. 5.25 ± 0.1 in <Code>log10(L_sun)</Code> is 177,828
          +46,044 −36,574 <Code>L_sun</Code>.
        </Note>
      </PageSection>

      <PageSection id="sources" title="Sources and citations">
        <p>
          Each value names its catalog and release, and each answer's <Code>metadata.catalogs</Code>{" "}
          lists every catalog it drew on: name, provider, release, license, citation and home page.
          Cite them when you publish. The{" "}
          <Link to="/sources" className={LINK}>
            data sources
          </Link>{" "}
          say what Arcosmos holds of each and how it's kept.
        </p>
      </PageSection>
    </GuidePage>
  );
}
