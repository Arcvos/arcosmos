import { NOMINAL_SOLAR_IRRADIANCE } from "@arcosmos/astronomy";
import { Link, createFileRoute } from "@tanstack/react-router";
import { CodeBox } from "#/components/docs/CodeBox";
import { GuidePage } from "#/components/docs/guides/GuidePage";
import { ErrorTable, MethodReference } from "#/components/docs/guides/SdkReference";
import { guideHead } from "#/components/docs/guides/guides";
import { PageSection } from "#/components/layout/ContentPage";
import { Code, List, Note } from "#/components/ui/prose";
import { LINK } from "#/components/ui/looks";

const TO = "/docs/guides/python";

export const Route = createFileRoute("/docs/guides/python")({
  head: () => guideHead(TO),
  component: PythonGuide,
});

// Each snippet was type-checked with mypy (strict) against arcosmos 0.2.0 and run against the
// production API on 2026-12-29; the comments are what it printed.

const PIP = `pip install "arcosmos[astropy]"`;

const UV = `uv add "arcosmos[astropy]"`;

const CLIENT = `from arcosmos import Arcosmos

astro = Arcosmos()  # reads ARCOSMOS_API_KEY from the environment

# Or with a key you pass, closed when the block ends
with Arcosmos(api_key="arc_…") as astro:
    ...`;

const FIRST = `answer = astro.objects.get("Betelgeuse")
star = answer["data"]

print(star["canonical_name"], star["object_type"])  # Betelgeuse star
print(len(star["identifiers"]), len(star["measurements"]))  # 45 41

for m in star["measurements"]:
    if m["quantity"] == "parallax":
        print(m["value"], m["unit"], m["uncertainty"], m["source"]["catalog"])
# 6.55 mas {'kind': 'symmetric', 'value': 0.83} hipparcos
# 5.8 mas {'kind': 'symmetric', 'value': 0.4} literature
# 4.51 mas {'kind': 'symmetric', 'value': 0.8} literature
# 6.55 mas {'kind': 'symmetric', 'value': 0.83} simbad

print([c["id"] for c in answer["metadata"]["catalogs"]])  # ['hipparcos', 'jmdc', 'jsdc', 'literature', 'simbad']`;

const TYPES = `from arcosmos.types import Measurement, Object


def parallaxes(star: Object) -> list[Measurement]:
    return [m for m in star["measurements"] if m["quantity"] == "parallax"]`;

const CALLS = `# GET /objects/{identifier}/distance/{other}: the path's parameters, in order
data = astro.objects.distance("Proxima Centauri", "Sirius")["data"]
print(data["distance"]["value"], data["distance"]["unit"])  # 2.867592811682429 pc

# GET /objects/{identifier}/nearby?radius=10 ly&has_planets=true: then keyword arguments
nearby = astro.objects.nearby("Sun", radius="10 ly", has_planets=True)
print([s["object"] and s["object"]["canonical_name"] for s in nearby.data])
# ['Proxima Centauri', "Barnard's star", 'Lalande 21185']

# POST /objects/resolve: the body, as keyword arguments too
resolved = astro.objects.resolve(identifiers=["Vega", "HD 209458"])["data"]
print([r["status"] for r in resolved])  # ['resolved', 'resolved']`;

const PAGES = `# The first page, as the API sent it
page = astro.exoplanets.search(distance_max="50 ly", sort="distance", limit=10)
print(len(page.data), page.total)  # 10 227

# Iterated, every result, page after page
for planet in astro.exoplanets.search(distance_max="50 ly"):
    print(planet["name"])  # Proxima Cen b, Proxima Cen d, Barnard b, … 227 in all

# Or every page in turn
for response in astro.exoplanets.search(distance_max="50 ly", limit=100).pages():
    print(len(response["data"]), response["metadata"]["page"]["next_cursor"])
# 100 eyJ…, 100 eyJ…, 27 None`;

const ASYNC = `import asyncio

from arcosmos import AsyncArcosmos


async def main() -> None:
    async with AsyncArcosmos() as astro:
        sirius, vega = await asyncio.gather(
            astro.objects.get("Sirius"),
            astro.objects.get("Vega"),
        )
        print(sirius["data"]["canonical_name"], vega["data"]["canonical_name"])  # Sirius Vega

        page = await astro.exoplanets.search(distance_max="50 ly")  # the first page
        print(page.total)  # 227
        async for planet in astro.exoplanets.search(distance_max="50 ly"):  # every planet
            print(planet["name"])


asyncio.run(main())`;

const VALUES = `import astropy.units as u

from arcosmos import quantity, sky_coord

# A query takes text with a unit, or an Astropy Quantity
near = astro.objects.nearby("Sun", radius=3 * u.pc)  # sent as radius=3 pc
print(near.total)  # 12

proxima = astro.objects.get("Proxima Centauri")["data"]
parallax = next(m for m in proxima["measurements"] if m["quantity"] == "parallax")
measured = quantity(parallax)
print(measured.value, measured.uncertainty)  # 768.0665391873573 mas Symmetric(sigma=<Quantity 0.05620123 mas>)
print(measured.to("arcsec"))  # 0.7680665391873573 ± 5.6201234000000006e-05 arcsec

if proxima["position"] is not None:
    print(sky_coord(proxima["position"]).galactic.to_string())  # 313.926 -1.91776`;

const ERRORS = `from arcosmos import AmbiguousIdentifierError, ArcosmosConnectionError, ArcosmosError, NotFoundError

try:
    astro.objects.get("tau CMa")
except AmbiguousIdentifierError as e:  # a 300
    print(e.status, [c["canonical_name"] for c in e.details["candidates"]])  # 300 ['tau CMa', 'Tau CMa']
except NotFoundError as e:  # a 404, with names that look like it
    print(e.details and [s["name"] for s in e.details["suggestions"]])  # for "Betelguese": ['Betelgeuse']
except ArcosmosError as e:  # any other answer the API gave
    print(e.status, e.code, e.message)
except ArcosmosConnectionError as e:  # no answer at all
    print("timed out" if e.timed_out else "no connection")`;

const OPTIONS = `import httpx

astro = Arcosmos(
    api_key="arc_…",  # default: the ARCOSMOS_API_KEY environment variable
    base_url="https://api.arcosmos.space/api/v1",  # the default
    timeout=60.0,  # seconds per attempt, the default
    max_retries=2,  # the default
    http_client=httpx.Client(proxy="http://localhost:8080"),  # your own httpx client
)

# A copy with other settings, sharing the connection
astro.with_options(timeout=5, max_retries=0).objects.get("Vega")`;

const REQUEST = `answer = astro.request("getType", path={"otype": "LP?"})
print(answer["data"]["description"])  # Long-Period Variable Candidate`;

function PythonGuide() {
  return (
    <GuidePage
      to={TO}
      lead={
        <p>
          <Code>arcosmos</Code> is the API's client for Python, sync and async. Each method is one
          route of the API, its types come from the API's own OpenAPI document, and it returns the
          API's JSON exactly as sent. With Astropy, values become Quantities and coordinates. This
          guide installs it, fetches some data, and lists every method it has.
        </p>
      }
    >
      <PageSection id="install" title="Install">
        <p>
          It needs Python 3.11 or later. Install it from{" "}
          <a href="https://pypi.org/project/arcosmos/" className={LINK}>
            PyPI
          </a>
          , with pip or uv:
        </p>
        <CodeBox code={PIP} lang="bash" label="Copy the install command" />
        <CodeBox code={UV} lang="bash" label="Copy the install command" />
        <p>
          Its dependencies are httpx and anyio. The <Code>astropy</Code> extra is optional: only{" "}
          <Code>quantity</Code>, <Code>sky_coord</Code>, <Code>unit</Code> and Quantity arguments
          need it, so leave out <Code>[astropy]</Code> if you don't use them.
        </p>
        <p>
          It is version 0.x, so its surface may still change. Its source is in{" "}
          <a
            href="https://github.com/Arcvos/arcosmos/tree/master/packages/python-sdk#readme"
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
          . Given none, it reads <Code>ARCOSMOS_API_KEY</Code> from the environment, and with no key
          at all it raises a <Code>ValueError</Code> at once:
        </p>
        <CodeBox code={CLIENT} lang="python" label="Copy the setup" />
        <p>
          A client holds a pool of connections. Make one and reuse it, and close it with{" "}
          <Code>close()</Code> or a <Code>with</Code> block when you're done.
        </p>
        <Note>
          Keep your key out of notebooks and code you share: read it from the environment instead.
        </Note>
      </PageSection>

      <PageSection id="first-request" title="Fetch an object">
        <p>
          <Code>objects.get</Code> takes any name, designation or object id, and returns the object
          with every identifier it goes by and every value each catalog publishes for it:
        </p>
        <CodeBox code={FIRST} lang="python" label="Copy the example" />
        <p>
          Every answer is a dict, <Code>{'{"data": …, "metadata": …}'}</Code>, typed by the
          TypedDicts in <Code>arcosmos.types</Code>, so mypy, Pyright and your editor know every
          field. Each field's description is in its docstring. Use them in your own code:
        </p>
        <CodeBox code={TYPES} lang="python" label="Copy the example" />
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
          first, then the query or body as keyword arguments, with the API's own names.
        </p>
        <CodeBox code={CALLS} lang="python" label="Copy the example" />
      </PageSection>

      <PageSection id="pages" title="Lists in pages">
        <p>
          A route that lists things returns a <Code>Page</Code>: the first page, which iterates over
          every result, following each page's <Code>next_cursor</Code> with the same query until the
          last.
        </p>
        <CodeBox code={PAGES} lang="python" label="Copy the example" />
        <List>
          <li>
            <Code>page.data</Code> is this page's results, <Code>page.total</Code> how many there
            are, <Code>page.next_cursor</Code> the next page's cursor, and{" "}
            <Code>page.response</Code> the page as the API sent it.
          </li>
          <li>
            Later pages are fetched as the loop reaches them, so <Code>break</Code> stops the
            requests too.
          </li>
          <li>
            <Code>limit</Code> sets how many results a page holds. Each page is one request toward
            your quota.
          </li>
        </List>
      </PageSection>

      <PageSection id="async" title="Async">
        <p>
          <Code>AsyncArcosmos</Code> has the same methods, awaited, on asyncio or trio. Its paged
          methods send nothing until awaited, for the first page, or iterated with{" "}
          <Code>async for</Code>, for every result.
        </p>
        <CodeBox code={ASYNC} lang="python" label="Copy the example" />
      </PageSection>

      <PageSection id="values" title="Quantities and positions">
        <p>
          A quantity you send is text with a unit, as the API takes it (<Code>"10 ly"</Code>,{" "}
          <Code>"30 arcsec"</Code>), or an Astropy Quantity. One in another unit of the same kind is
          converted to a unit the parameter takes, and one of another kind raises.
        </p>
        <CodeBox code={VALUES} lang="python" label="Copy the example" />
        <List>
          <li>
            <Code>quantity(measurement)</Code> gives a <Code>Measured</Code>: its <Code>value</Code>
            , an Astropy Quantity, with its <Code>uncertainty</Code> and <Code>limit</Code> beside
            it, since a Quantity holds no uncertainty.
          </li>
          <li>
            The uncertainty keeps its published form: <Code>Symmetric</Code>,{" "}
            <Code>Asymmetric</Code>, <Code>Percentiles</Code>, or the <Code>ErrorEllipse</Code>{" "}
            SIMBAD gives a proper motion.
          </li>
          <li>
            <Code>.to(unit)</Code> converts the value and its uncertainty together. Between a
            logarithm and its unit, such as <Code>log10(L_sun)</Code> and <Code>L_sun</Code>, each
            end of the error converts, so a symmetric error becomes an asymmetric one.
          </li>
          <li>
            <Code>sky_coord(position)</Code> is an Astropy SkyCoord in ICRS at the position's epoch.
            Pass <Code>distance</Code>, <Code>pm_ra_cosdec</Code>, <Code>pm_dec</Code> and{" "}
            <Code>radial_velocity</Code> to move it with <Code>apply_space_motion</Code>.
          </li>
          <li>
            <Code>unit(text)</Code> is the Astropy unit for a unit as the API writes it:{" "}
            <Code>ly</Code> is <Code>lyr</Code>, <Code>log10(X)</Code> is <Code>dex(X)</Code>, and{" "}
            <Code>S_earth</Code> is defined at {NOMINAL_SOLAR_IRRADIANCE} W/m².
          </li>
        </List>
      </PageSection>

      <PageSection id="errors" title="Errors and retries">
        <p>
          An answer the API gives instead of data raises an <Code>ArcosmosError</Code>, with the
          HTTP <Code>status</Code>, the API's <Code>code</Code> and <Code>message</Code>, and the{" "}
          <Code>details</Code> that code carries. Each code has a subclass of its own, with its
          details typed, so you can catch just the ones you handle. A request that gets no answer at
          all raises an <Code>ArcosmosConnectionError</Code>.
        </p>
        <CodeBox code={ERRORS} lang="python" label="Copy the example" />
        <ErrorTable lang="python" />
        <List>
          <li>
            <strong className="font-semibold text-foreground">Retries:</strong> a{" "}
            <Code>rate_limited</Code> answer is retried after its <Code>Retry-After</Code>, and a
            502, 503, 504 or failed connection after a backoff, up to <Code>max_retries</Code> times
            (2 by default).
          </li>
          <li>
            A code the API adds later arrives as an <Code>ArcosmosError</Code> with that code. An
            answer that isn't the API's, such as a proxy's, has the code{" "}
            <Code>http_&lt;status&gt;</Code>.
          </li>
          <li>
            <Code>astro.quota</Code> is the month's <Code>limit</Code>, <Code>remaining</Code> and{" "}
            <Code>resets_at</Code>, from the last response that carried them, or None before one
            has.
          </li>
        </List>
      </PageSection>

      <PageSection id="options" title="Options">
        <CodeBox code={OPTIONS} lang="python" label="Copy the example" />
        <p>
          A client you pass as <Code>http_client</Code> (an <Code>httpx.AsyncClient</Code> for{" "}
          <Code>AsyncArcosmos</Code>) is yours to close: the SDK leaves it open.
        </p>
      </PageSection>

      <PageSection id="any-operation" title="Any operation by its id">
        <p>
          <Code>astro.request</Code> sends any operation by its operationId, untyped. The ids are
          the anchors of the routes in the{" "}
          <Link to="/docs/api" className={LINK}>
            API reference
          </Link>
          :
        </p>
        <CodeBox code={REQUEST} lang="python" label="Copy the example" />
      </PageSection>

      <PageSection id="methods" title="Every method">
        <p>
          Every method of the client, by group. Each is one route of the API and links to it in the
          reference, which documents every parameter and field. On <Code>AsyncArcosmos</Code> each
          is the same, awaited, and a paged one returns an <Code>AsyncPaged</Code>.
        </p>
        <MethodReference lang="python" />
      </PageSection>
    </GuidePage>
  );
}
