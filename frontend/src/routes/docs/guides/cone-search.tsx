import { Link, createFileRoute } from "@tanstack/react-router";
import { Answer, Example, GuidePage } from "#/components/docs/guides/GuidePage";
import { guideHead } from "#/components/docs/guides/guides";
import { PageSection } from "#/components/layout/ContentPage";
import { Code, List, Note } from "#/components/ui/prose";
import { LINK } from "#/components/ui/looks";

const TO = "/docs/guides/cone-search";

export const Route = createFileRoute("/docs/guides/cone-search")({
  head: () => guideHead(TO),
  component: ConeSearch,
});

// Trimmed from the API's answers, 2026-12-29.
const FIRST_HIT = {
  object: {
    id: "36721d15-0143-4565-808f-3fd1a016b204",
    canonical_name: "Ori Region",
    object_type: null,
  },
  separation: { value: 0.07189034491022704, unit: "arcsec" },
  position: {
    ra: 83.82208333333332,
    dec: -5.391111111111111,
    unit: "deg",
    frame: "ICRS",
    epoch: 2000,
    uncertainty: null,
    quality: "D",
    reference: null,
  },
  source: { catalog: "simbad", release: "2026-10-14.2", record: "3580414" },
};

const BARNARD = {
  object: {
    id: "09218ba1-f15c-4001-b8aa-89e0ad91264f",
    canonical_name: "Barnard's star",
    object_type: "star",
  },
  separation: { value: 0.16407767832799644, unit: "arcsec" },
  position: {
    ra: 269.4520769586187,
    dec: 4.693364966576667,
    unit: "deg",
    frame: "ICRS",
    epoch: 2000,
    uncertainty: { kind: "error_ellipse", major: 0.0262, minor: 0.029, angle_deg: 90, unit: "mas" },
    quality: "A",
    reference: {
      bibcode: "2020yCat.1350....0G",
      url: "https://ui.adsabs.harvard.edu/abs/2020yCat.1350....0G",
    },
  },
  moved: {
    ra: 269.4484987609994,
    dec: 4.739465473506108,
    unit: "deg",
    frame: "ICRS",
    epoch: 2016,
    proper_motion: { ra: -801.551, dec: 10362.394, unit: "mas/yr" },
    uncertainty: { kind: "symmetric", value: 0.5126699132970454, unit: "mas" },
  },
  source: { catalog: "simbad", release: "2026-10-14.2", record: "2669393" },
};

function ConeSearch() {
  return (
    <GuidePage
      to={TO}
      lead={
        <p>
          A cone search lists every object within an angle of a position, nearest first: stars,
          galaxies, nebulae and every other kind SIMBAD and the hosted catalogs hold. A cross-match
          does the same for a list of positions at once, moving each star by its proper motion to
          the epoch the positions were observed at.
        </p>
      }
    >
      <PageSection id="cone" title="Every object around a position">
        <p>
          Give <Code>ra</Code> and <Code>dec</Code> in ICRS decimal degrees and a{" "}
          <Code>radius</Code> in <Code>arcsec</Code>, <Code>arcmin</Code> or <Code>deg</Code>, up to
          1 deg. Here, 30 arcseconds around the Trapezium, the young cluster at the heart of the
          Orion Nebula:
        </p>
        <Example name="cone" />
        <p>
          Each object comes with its <Code>separation</Code> from the center and its position as
          published, with the catalog's uncertainty, quality grade and reference.
        </p>
        <Answer value={FIRST_HIT} caption="The nearest of the 251" />
        <Note>
          Positions are as published, with no proper motion applied. SIMBAD's are at J2000, so a
          fast-moving star may be found where it was in 2000, not where it is now. To match against
          positions observed at another time, use the cross-match below.
        </Note>
      </PageSection>

      <PageSection id="around-an-object" title="Around an object">
        <p>
          <Code>GET /objects/{"{identifier}"}/cone</Code> draws the cone on an object's own
          position, and leaves the object itself out. Around the globular cluster M 13:
        </p>
        <Example name="objectCone" />
        <p>
          A crowded field holds hundreds or thousands of objects. They come in pages, nearest first,
          with a cursor to the next, and the SDKs follow it when you iterate.
        </p>
      </PageSection>

      <PageSection id="cross-match" title="Cross-match a list of positions">
        <p>
          <Code>POST /sky/match</Code> takes up to 100 positions and a radius, and finds the objects
          within the radius of each:
        </p>
        <List>
          <li>
            Each position is <Code>ra</Code>, <Code>dec</Code> and, if it isn't J2000, the{" "}
            <Code>epoch</Code> it was observed at, a Julian year from 1900 to 2100.
          </li>
          <li>
            <Code>radius</Code> is at most 60 arcsec, and <Code>limit</Code> the most matches kept
            for each position: 5 unless you say, at most 50.
          </li>
          <li>
            Each position answers, in the order sent, <Code>matched</Code> (with the{" "}
            <Code>total</Code> within the radius and the nearest up to <Code>limit</Code>),{" "}
            <Code>unmatched</Code>, or <Code>invalid</Code> for a coordinate or epoch out of range.
          </li>
          <li>The batch costs one request for every 10 positions.</li>
        </List>
        <p>
          Each SIMBAD star is moved to the position's epoch before it's measured against it: by its
          proper motion, and by its parallax and radial velocity where SIMBAD has them, as Astropy's{" "}
          <Code>apply_space_motion</Code> moves a star. Barnard's star crosses 10 arcseconds of sky
          a year, so it's 2.8 arcminutes from its J2000 position where Gaia saw it in 2016, and
          still found within 5 arcseconds:
        </p>
        <Example name="match" />
        <p>
          A star's planets share its position and proper motion in SIMBAD, so they match beside it.
          Each match gives its <Code>position</Code> as published and <Code>moved</Code>, where it
          was moved to, with an uncertainty in mas from the position's error and its proper motion's
          over the years moved.
        </p>
        <Answer value={BARNARD} caption="Barnard's star, among the first position's matches" />
      </PageSection>

      <PageSection id="gaia" title="Gaia's sources">
        <p>
          The cone search and the cross-match search the objects Arcosmos stores: SIMBAD's and the
          hosted catalogs'. Gaia's 1.8 billion sources have a cone search of their own,{" "}
          <Code>GET /catalogs/gaia-dr3/cone</Code>, with bounds on magnitude and parallax:{" "}
          <Link to="/docs/guides/gaia" hash="cone" className={LINK}>
            the Gaia guide
          </Link>{" "}
          shows it.
        </p>
      </PageSection>
    </GuidePage>
  );
}
