import { Link, createFileRoute } from "@tanstack/react-router";
import { CodeBox } from "#/components/docs/CodeBox";
import { Answer, Example, GuidePage } from "#/components/docs/guides/GuidePage";
import { GUIDES, guideHead } from "#/components/docs/guides/guides";
import { PageSection } from "#/components/layout/ContentPage";
import { Code, List, Note } from "#/components/ui/prose";
import { LINK } from "#/components/ui/looks";

const TO = "/docs/guides/getting-started";

export const Route = createFileRoute("/docs/guides/getting-started")({
  head: () => guideHead(TO),
  component: GettingStarted,
});

const TS_SETUP = `import { Arcosmos, ArcosmosError, quantity } from "@arcosmos/sdk";

const astro = new Arcosmos(); // reads ARCOSMOS_API_KEY`;

const PYTHON_INSTALL = `pip install "arcosmos[astropy]"`;

const PYTHON_SETUP = `from arcosmos import Arcosmos, quantity

astro = Arcosmos()  # reads ARCOSMOS_API_KEY`;

// Trimmed from GET /objects/Betelgeuse, 2026-12-29.
const FIRST_ANSWER = {
  data: {
    id: "ef957432-56ce-418c-b315-f03357c83dac",
    canonical_name: "Betelgeuse",
    object_type: "star",
    position: {
      ra: 88.79293899077537,
      dec: 7.407063995272694,
      unit: "deg",
      frame: "ICRS",
      epoch: 2000,
      uncertainty: {
        kind: "error_ellipse",
        major: 9.040423,
        minor: 5.716997,
        angle_deg: 90,
        unit: "mas",
      },
      quality: "A",
      reference: {
        bibcode: "2007A&A...474..653V",
        url: "https://ui.adsabs.harvard.edu/abs/2007A%26A...474..653V",
      },
      source: { catalog: "simbad", release: "2026-10-14.2" },
    },
    measurements: [
      {
        quantity: "parallax",
        value: 6.55,
        unit: "mas",
        uncertainty: { kind: "symmetric", value: 0.83 },
        source: { catalog: "hipparcos", release: "2026-11-30", record: "27989" },
      },
    ],
  },
  metadata: {
    api_version: "v1",
    resolution: {
      query: "Betelgeuse",
      method: "identifier",
      matched_identifier: "Betelgeuse",
      namespace: "name",
      match: "name",
      confidence: 1,
    },
    catalogs: [
      {
        id: "hipparcos",
        name: "Hipparcos, the New Reduction",
        release: "2026-11-30",
        citation:
          "van Leeuwen F. 2007, A&A 474, 653 (2007A&A...474..653V). This research has made use of the VizieR catalogue access tool, CDS, Strasbourg, France (DOI: 10.26093/cds/vizier).",
      },
    ],
  },
};

// GET /objects/Sun/nearby?radius=10, 2026-12-05.
const BAD_UNIT = {
  error: {
    code: "invalid_request",
    message: 'radius must be a distance with a unit, such as "10 ly" or "3 pc".',
    details: {
      target: "query",
      issues: [
        {
          path: "radius",
          message: 'radius must be a distance with a unit, such as "10 ly" or "3 pc".',
        },
      ],
    },
  },
};

function GettingStarted() {
  return (
    <GuidePage
      to={TO}
      lead={
        <p>
          The Arcosmos API answers questions about stars, exoplanets, galaxies and the sky with
          values from SIMBAD, Gaia, the NASA Exoplanet Archive and other catalogs, each with its
          unit, its uncertainty and the catalog it came from. This guide gets you a key, a client
          and a first answer.
        </p>
      }
    >
      <PageSection id="key" title="Get a key">
        <p>
          <Link to="/api-keys" className={LINK}>
            Sign in
          </Link>{" "}
          with Google or GitHub and create a key. It starts with <Code>arc_</Code> and is shown
          once, so copy it then: only its hash is stored. Send it with every request as{" "}
          <Code>Authorization: Bearer arc_…</Code>. The examples here read it from the environment
          variable <Code>ARCOSMOS_API_KEY</Code>.
        </p>
        <p>
          The free plan allows 10,000 requests a month, at most 10 in any 10 seconds, and two keys.
          The{" "}
          <Link to="/pricing" className={LINK}>
            paid plans
          </Link>{" "}
          allow more.
        </p>
        <Note>
          Keep your key on a server. A key in code that a browser downloads is anyone's to use.
        </Note>
      </PageSection>

      <PageSection id="install" title="Install a client">
        <p>
          curl needs nothing. Every route is under <Code>https://api.arcosmos.space/api/v1</Code>.
        </p>
        <p>
          For TypeScript and JavaScript, in Node, browsers, Workers, Deno or Bun, install the SDK
          (also published under the plain name <Code>arcosmos</Code>):
        </p>
        <CodeBox code="npm install @arcosmos/sdk" lang="bash" label="Copy the install command" />
        <CodeBox code={TS_SETUP} lang="ts" label="Copy the setup" />
        <p>
          For Python 3.11 or later, install the SDK from PyPI. The <Code>astropy</Code> extra is
          optional: it adds Astropy quantities and coordinates.
        </p>
        <CodeBox code={PYTHON_INSTALL} lang="bash" label="Copy the install command" />
        <CodeBox code={PYTHON_SETUP} lang="python" label="Copy the setup" />
        <p>
          Both clients mirror the API: one method per route, named as its path is (
          <Code>objects.nearby</Code> is <Code>GET /objects/{"{identifier}"}/nearby</Code>), with
          the API's own parameter names. They return the API's JSON as it was sent, and Python's{" "}
          <Code>AsyncArcosmos</Code> does the same with <Code>await</Code>. The{" "}
          <Link to="/docs/guides/typescript" className={LINK}>
            TypeScript SDK
          </Link>{" "}
          and{" "}
          <Link to="/docs/guides/python" className={LINK}>
            Python SDK
          </Link>{" "}
          guides show each client in full, with every method it has.
        </p>
      </PageSection>

      <PageSection id="first-request" title="Your first request">
        <p>Look up a star by name:</p>
        <Example name="first" />
        <p>
          Every answer is <Code>{"{ data, metadata }"}</Code>. Here <Code>data</Code> is the star:
          its id, its name and type, its position, every identifier it goes by, and every value each
          catalog publishes for it. <Code>metadata.resolution</Code> says how the name was matched,
          and <Code>metadata.catalogs</Code> lists each catalog the answer drew on, with its license
          and how to cite it.
        </p>
        <Answer
          value={FIRST_ANSWER}
          caption="The answer, trimmed to one of its 41 measurements and one of its 5 catalogs"
        />
      </PageSection>

      <PageSection id="values" title="Values and units">
        <p>
          Each value is given as its catalog published it: never rounded, converted or averaged, and
          with its uncertainty in the form the catalog gives. Two catalogs' parallaxes are two
          measurements, each naming its source. Values the API computes, such as a star's radius
          from its angular diameter and parallax, are kept apart in <Code>derived</Code>, with their
          method and inputs.{" "}
          <Link to="/docs/guides/measurements" className={LINK}>
            Measurements and units
          </Link>{" "}
          has the details.
        </p>
        <p>
          A quantity you send carries its unit: <Code>radius=10 ly</Code>,{" "}
          <Code>distance_max=3 pc</Code>, <Code>radius=30 arcsec</Code>. A bare number is refused,
          so a radius is never read in the wrong unit. Coordinates (<Code>ra</Code>,{" "}
          <Code>dec</Code>) are ICRS decimal degrees.
        </p>
      </PageSection>

      <PageSection id="pages" title="Lists come in pages">
        <p>
          A route that lists things takes <Code>limit</Code> and gives <Code>metadata.page</Code>:
          its <Code>limit</Code>, the <Code>total</Code>, and a <Code>next_cursor</Code> to send as{" "}
          <Code>cursor</Code> for the next page, null on the last. The SDKs follow the cursors for
          you when you iterate:
        </p>
        <Example name="pages" />
      </PageSection>

      <PageSection id="errors" title="Errors">
        <p>
          An error is <Code>{"{ error: { code, message, details } }"}</Code>, and each code has
          details of its own:
        </p>
        <List>
          <li>
            <Code>invalid_request</Code> (400): a parameter is missing, malformed or unknown. A
            misspelled <Code>distanse_max</Code> is refused rather than ignored, and the message
            lists the parameters the route takes.
          </li>
          <li>
            <Code>api_key_required</Code> or <Code>invalid_api_key</Code> (401).
          </li>
          <li>
            <Code>not_found</Code> (404): nothing goes by that name.{" "}
            <Code>details.suggestions</Code> offers names that look like it.
          </li>
          <li>
            <Code>ambiguous_identifier</Code> (300): the name fits several objects equally well.{" "}
            <Code>details.candidates</Code> lists them, to request one by its id.
          </li>
          <li>
            <Code>rate_limited</Code> or <Code>quota_exceeded</Code> (429), with{" "}
            <Code>Retry-After</Code> in seconds.
          </li>
        </List>
        <Answer value={BAD_UNIT} caption="A bare number where a distance was needed" />
        <p>
          In the SDKs an error is an <Code>ArcosmosError</Code>, with its status, code and details.
          They wait out a <Code>rate_limited</Code> answer's <Code>Retry-After</Code> and retry a
          502, 503 or 504, up to twice.
        </p>
        <Example name="errors" />
      </PageSection>

      <PageSection id="quota" title="Your quota">
        <p>
          Each response that counts toward your month carries <Code>X-Quota-Limit</Code>,{" "}
          <Code>X-Quota-Remaining</Code> and <Code>X-Quota-Reset</Code>. A batch of up to 100 names
          or positions costs one request for every 10. Answers with a 429 or a 5xx status don't
          count. Your{" "}
          <Link to="/account" className={LINK}>
            account
          </Link>{" "}
          shows the month's usage by day, route and key.
        </p>
      </PageSection>

      <PageSection id="next" title="Next">
        <List>
          {GUIDES.slice(1).map((guide) => (
            <li key={guide.to}>
              <Link to={guide.to} className={LINK}>
                {guide.title}
              </Link>
              : {guide.summary.charAt(0).toLowerCase() + guide.summary.slice(1)}
            </li>
          ))}
        </List>
      </PageSection>
    </GuidePage>
  );
}
