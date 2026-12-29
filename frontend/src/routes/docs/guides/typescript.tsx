import { Link, createFileRoute } from "@tanstack/react-router";
import { CodeBox } from "#/components/docs/CodeBox";
import { PageSection } from "#/components/layout/ContentPage";
import { Code, List, Note } from "#/components/ui/prose";
import { LINK } from "#/components/ui/looks";
import { GuidePage } from "#/components/docs/guides/GuidePage";
import { ErrorTable, MethodReference } from "#/components/docs/guides/SdkReference";
import { guideHead } from "#/components/docs/guides/guides";

const TO = "/docs/guides/typescript";

export const Route = createFileRoute("/docs/guides/typescript")({
  head: () => guideHead(TO),
  component: TypeScriptGuide,
});

// Each snippet was type-checked against @arcosmos/sdk 0.2.0 and run against the production API
// on 2026-12-29; the comments are what it printed.

const INSTALL = `npm install @arcosmos/sdk`;

const CLIENT = `import { Arcosmos } from "@arcosmos/sdk";

const astro = new Arcosmos(); // reads ARCOSMOS_API_KEY from the environment`;

const CLIENT_WORKER = `// In a Cloudflare Worker, from its secrets
const astro = new Arcosmos({ apiKey: env.ARCOSMOS_API_KEY });`;

const FIRST = `const { data: star, metadata } = await astro.objects.get("Betelgeuse");

console.log(star.canonical_name, star.object_type); // Betelgeuse star
console.log(star.identifiers.length, star.measurements.length); // 45 41

for (const m of star.measurements.filter((m) => m.quantity === "parallax")) {
  console.log(m.value, m.unit, m.uncertainty, m.source.catalog);
}
// 6.55 mas { kind: 'symmetric', value: 0.83 } hipparcos
// 5.8 mas { kind: 'symmetric', value: 0.4 } literature
// 4.51 mas { kind: 'symmetric', value: 0.8 } literature
// 6.55 mas { kind: 'symmetric', value: 0.83 } simbad

console.log(metadata.catalogs.map((c) => c.id)); // [ 'hipparcos', 'jmdc', 'jsdc', 'literature', 'simbad' ]`;

const TYPES = `import type { Schemas } from "@arcosmos/sdk";

function parallaxes(star: Schemas["Object"]): Schemas["Measurement"][] {
  return star.measurements.filter((m) => m.quantity === "parallax");
}`;

const CALLS = `// GET /objects/{identifier}/distance/{other}: the path's parameters, in order
const { data } = await astro.objects.distance("Proxima Centauri", "Sirius");
console.log(data.distance.value, data.distance.unit); // 2.867592811682429 pc

// GET /objects/{identifier}/nearby?radius=10 ly&has_planets=true: then the query
const nearby = await astro.objects.nearby("Sun", { radius: "10 ly", has_planets: true });
console.log(nearby.data.map((s) => s.object?.canonical_name));
// [ 'Proxima Centauri', "Barnard's star", 'Lalande 21185' ]

// POST /objects/resolve: the body
const resolved = await astro.objects.resolve({ identifiers: ["Vega", "HD 209458"] });
console.log(resolved.data.map((r) => r.status)); // [ 'resolved', 'resolved' ]`;

const PAGES = `// Awaited, it is the first page, as the API sends it
const first = await astro.exoplanets.search({ distance_max: "50 ly", sort: "distance", limit: 10 });
console.log(first.data.length, first.metadata.page.total); // 10 227

// Iterated, it is every result, page after page
for await (const planet of astro.exoplanets.search({ distance_max: "50 ly" })) {
  console.log(planet.name); // Proxima Cen b, Proxima Cen d, Barnard b, … 227 in all
}

// Or every page in turn
for await (const page of astro.exoplanets.search({ distance_max: "50 ly", limit: 100 }).pages()) {
  console.log(page.data.length, page.metadata.page.next_cursor); // 100 'eyJ…', 100 'eyJ…', 27 null
}`;

const VALUES = `import { q } from "@arcosmos/astronomy";
import { quantity, skyCoord } from "@arcosmos/sdk";

// A query takes text with a unit, or a Quantity
const near = await astro.objects.nearby("Sun", { radius: q(3, "pc") }); // sent as radius=3 pc
console.log(near.metadata.page.total); // 12

const { data } = await astro.objects.get("Proxima Centauri");
const parallax = data.measurements.find((m) => m.quantity === "parallax")!;
console.log(quantity(parallax, "angle").to("arcsec").toString());
// 0.7680665391873573 ± 0.000056201234000000006 arcsec
console.log(skyCoord(data.position!).galactic.toString()); // 313.926 -1.91776`;

const ERRORS = `import { ArcosmosError, ConnectionError } from "@arcosmos/sdk";

try {
  await astro.objects.get("tau CMa");
} catch (e) {
  if (e instanceof ArcosmosError && e.is("ambiguous_identifier")) {
    console.log(e.status, e.details.candidates.map((c) => c.canonical_name)); // 300 [ 'tau CMa', 'Tau CMa' ]
  } else if (e instanceof ArcosmosError && e.is("not_found")) {
    console.log(e.details?.suggestions?.map((s) => s.name)); // for "Betelguese": [ 'Betelgeuse' ]
  } else if (e instanceof ConnectionError) {
    console.log(e.timedOut ? "timed out" : "no connection");
  } else {
    throw e;
  }
}`;

const OPTIONS = `const astro = new Arcosmos({
  apiKey: process.env.ARCOSMOS_API_KEY, // the default
  baseUrl: "https://api.arcosmos.space/api/v1", // the default
  maxRetries: 2, // the default
  timeout: 60_000, // milliseconds per attempt, the default
  fetch: loggingFetch, // your own fetch, to log or proxy requests
});

// Every method takes options for its own request last
const controller = new AbortController();
await astro.objects.get("Vega", { signal: controller.signal, timeout: 5_000, maxRetries: 0 });`;

const REQUEST = `const { data } = await astro.request("getType", { path: { otype: "LP?" } });
console.log(data.label, "-", data.description); // LongPeriodV*_Candidate - Long-Period Variable Candidate`;

function TypeScriptGuide() {
  return (
    <GuidePage
      to={TO}
      lead={
        <p>
          <Code>@arcosmos/sdk</Code> is the API's client for TypeScript and JavaScript. Each method
          is one route of the API, its types come from the API's own OpenAPI document, and it
          returns the API's JSON exactly as sent. This guide installs it, fetches some data, and
          lists every method it has.
        </p>
      }
    >
      <PageSection id="install" title="Install">
        <CodeBox code={INSTALL} lang="bash" label="Copy the install command" />
        <p>
          Or <Code>pnpm add</Code>, <Code>yarn add</Code>, <Code>bun add</Code>, or{" "}
          <Code>deno add npm:@arcosmos/sdk</Code>. It runs anywhere with <Code>fetch</Code>: Node
          20.3 or later, Deno, Bun, Cloudflare Workers and current browsers. The same package is
          also published under the plain name <Code>arcosmos</Code>.
        </p>
        <p>
          It is version 0.x, so its surface may still change between minor versions. Its source and
          changelog are in{" "}
          <a
            href="https://github.com/Arcvos/arcosmos/tree/master/packages/sdk#readme"
            className={LINK}
          >
            the repository
          </a>
          , under the Apache 2.0 license.
        </p>
      </PageSection>

      <PageSection id="client" title="Make a client">
        <p>
          The client needs an API key, which you{" "}
          <Link to="/api-keys" className={LINK}>
            create on your account
          </Link>
          . Given none, it reads <Code>ARCOSMOS_API_KEY</Code> from the environment:
        </p>
        <CodeBox code={CLIENT} lang="ts" label="Copy the setup" />
        <p>
          Where there is no <Code>process.env</Code>, as in a Worker, pass the key yourself. With no
          key at all, the constructor throws at once rather than at the first request.
        </p>
        <CodeBox code={CLIENT_WORKER} lang="ts" label="Copy the setup" />
        <Note>
          Keep your key on a server. A key in code that a browser downloads is anyone's to use.
        </Note>
      </PageSection>

      <PageSection id="first-request" title="Fetch an object">
        <p>
          <Code>objects.get</Code> takes any name, designation or object id, and returns the object
          with every identifier it goes by and every value each catalog publishes for it:
        </p>
        <CodeBox code={FIRST} lang="ts" label="Copy the example" />
        <p>
          Every answer is <Code>{"{ data, metadata }"}</Code>, typed from the API's OpenAPI
          document, with each field's description as its doc comment, so your editor completes and
          explains every field. <Code>Schemas</Code> names each shape, for your own functions:
        </p>
        <CodeBox code={TYPES} lang="ts" label="Copy the example" />
        <p>
          Nothing is parsed or converted for you: values come as published, with their units,
          uncertainties and sources.{" "}
          <Link to="/docs/guides/measurements" className={LINK}>
            Measurements and units
          </Link>{" "}
          says how to read them.
        </p>
      </PageSection>

      <PageSection id="calls" title="How a method is called">
        <p>
          Methods are grouped and named as the API's paths are: <Code>objects.nearby</Code> is{" "}
          <Code>GET /objects/{"{identifier}"}/nearby</Code>. A method takes the path's parameters
          first, then the query or body as one object, with the API's own parameter names in
          snake_case, then options for the request.
        </p>
        <CodeBox code={CALLS} lang="ts" label="Copy the example" />
        <p>
          Your editor knows each method's parameters, and which values each takes. An unknown
          parameter is a type error, and the client refuses it before sending anything.
        </p>
      </PageSection>

      <PageSection id="pages" title="Lists in pages">
        <p>
          A route that lists things returns a <Code>Paged</Code>. Await it for the first page, or
          iterate it with <Code>for await</Code> for every result: it follows each page's{" "}
          <Code>next_cursor</Code> with the same query until the last.
        </p>
        <CodeBox code={PAGES} lang="ts" label="Copy the example" />
        <List>
          <li>
            Nothing is sent until it is awaited or iterated, and the first page is asked for once.
          </li>
          <li>
            Pages are fetched as the loop reaches them, so <Code>break</Code> stops the requests
            too.
          </li>
          <li>
            <Code>limit</Code> sets how many results a page holds. Each page is one request toward
            your quota.
          </li>
        </List>
      </PageSection>

      <PageSection id="values" title="Quantities and positions">
        <p>
          A quantity you send is text with a unit, as the API takes it (<Code>"10 ly"</Code>,{" "}
          <Code>"30 arcsec"</Code>), or a <Code>Quantity</Code> from{" "}
          <Code>@arcosmos/astronomy</Code>, which you install beside the SDK. A Quantity in another
          unit of the same kind is converted to one the parameter takes. A bound has no uncertainty,
          so a Quantity with one is refused.
        </p>
        <p>
          Two helpers turn values in an answer into that package's types, to convert units,
          propagate errors or change frames:
        </p>
        <CodeBox code={VALUES} lang="ts" label="Copy the example" />
        <List>
          <li>
            <Code>quantity(measurement, kind?)</Code> keeps the measurement's limit and its
            uncertainty in the form published: symmetric, asymmetric, percentiles, or the error
            ellipse SIMBAD gives a proper motion. Given a kind, such as <Code>"angle"</Code>, it
            checks it, and the type says so. A label, such as a spectral type, throws.
          </li>
          <li>
            <Code>skyCoord(position, motion?)</Code> is a SkyCoord in ICRS at the position's epoch.
            Given a distance, proper motions and a radial velocity from the object's measurements,
            it can be moved to another epoch with <Code>applySpaceMotion</Code>.
          </li>
        </List>
      </PageSection>

      <PageSection id="errors" title="Errors and retries">
        <p>
          An answer the API gives instead of data throws an <Code>ArcosmosError</Code>, with the
          HTTP <Code>status</Code>, the API's <Code>code</Code> and <Code>message</Code>, and the{" "}
          <Code>details</Code> that code carries. <Code>e.is(code)</Code> narrows the details to
          that code's. A request that gets no answer at all throws a <Code>ConnectionError</Code>,
          with <Code>timedOut</Code> set when it ran past its timeout.
        </p>
        <CodeBox code={ERRORS} lang="ts" label="Copy the example" />
        <ErrorTable lang="ts" />
        <List>
          <li>
            <strong className="font-semibold text-foreground">Retries:</strong> a{" "}
            <Code>rate_limited</Code> answer is retried after its <Code>Retry-After</Code>, and a
            502, 503, 504 or failed connection after a backoff, up to <Code>maxRetries</Code> times
            (2 by default).
          </li>
          <li>
            A code the API adds later still arrives, as a string <Code>is</Code> doesn't know. An
            answer that isn't the API's, such as a proxy's, has the code{" "}
            <Code>http_&lt;status&gt;</Code>.
          </li>
          <li>
            <Code>astro.quota</Code> is the month's <Code>limit</Code>, <Code>remaining</Code> and{" "}
            <Code>resetsAt</Code>, from the last response that carried them, or null before one has.
          </li>
        </List>
      </PageSection>

      <PageSection id="options" title="Options">
        <CodeBox code={OPTIONS} lang="ts" label="Copy the example" />
        <p>
          A request's options override the client's for that request alone. Its <Code>signal</Code>{" "}
          abandons it, and the retries waiting after it.
        </p>
      </PageSection>

      <PageSection id="any-operation" title="Any operation by its id">
        <p>
          <Code>astro.request</Code> sends any operation by its operationId, typed as the methods
          are. The ids are the anchors of the routes in the{" "}
          <Link to="/docs/api" className={LINK}>
            API reference
          </Link>
          :
        </p>
        <CodeBox code={REQUEST} lang="ts" label="Copy the example" />
      </PageSection>

      <PageSection id="methods" title="Every method">
        <p>
          Every method of the client, by group. Each is one route of the API and links to it in the
          reference, which documents every parameter and field. Each also takes the request's
          options last, and a paged one returns a <Code>Paged</Code>.
        </p>
        <MethodReference lang="ts" />
      </PageSection>
    </GuidePage>
  );
}
