# arcosmos (Python)

The Arcosmos API from Python. Its methods mirror the API's routes, its types come from the
API's own OpenAPI document, and it returns the API's JSON exactly as sent. Helpers turn the
values into Astropy's quantities and coordinates, keeping each value's uncertainty beside it.
Sync and async clients, on Python 3.11 or later. Version 0.x: the surface may still change.

```sh
pip install "arcosmos[astropy]"
```

```python
from arcosmos import Arcosmos, quantity, sky_coord

astro = Arcosmos()  # reads ARCOSMOS_API_KEY, or Arcosmos(api_key=...)

proxima = astro.objects.get("Proxima Centauri")["data"]
if proxima["position"]:
    sky_coord(proxima["position"]).galactic.to_string()  # '313.926 -1.91776'
parallax = next(m for m in proxima["measurements"] if m["quantity"] == "parallax")
quantity(parallax).to("arcsec")  # 0.7680665391873573 ± 5.6201234000000006e-05 arcsec

for star in astro.objects.nearby("Sun", radius="10 ly", has_planets=True):
    print(star["object"] and star["object"]["canonical_name"], quantity(star["distance"]).to("ly"))
```

The same, async (on asyncio or trio):

```python
from arcosmos import AsyncArcosmos

async with AsyncArcosmos() as astro:
    proxima = await astro.objects.get("Proxima Centauri")
    async for star in astro.objects.nearby("Sun", radius="10 ly"):
        ...
```

Get a key at https://arcosmos.space/api-keys. The
[Python guide](https://arcosmos.space/docs/guides/python) walks through the client, and the
[other guides](https://arcosmos.space/docs/guides) through what the API does.

## Installing

`pip install arcosmos` installs the client alone, with httpx and anyio. Astropy is optional:
the `astropy` extra adds it, and only `quantity`, `sky_coord`, `unit` and Quantity arguments
need it. With uv, `uv add "arcosmos[astropy]"`.

## The methods

One method per route, named and grouped as the API's paths are. Path parameters come first,
then the query or body as keyword arguments, with the API's own names. The
[API reference](https://arcosmos.space/docs/api) documents every parameter and field, and
the same text is in each method's and type's docstring.

| Method | Route |
| --- | --- |
| `objects.get(identifier)` | `GET /objects/{identifier}` |
| `objects.planets(identifier)` | `GET /objects/{identifier}/planets` |
| `objects.nearby(identifier, radius=)` | `GET /objects/{identifier}/nearby`, paged |
| `objects.distance(identifier, other)` | `GET /objects/{identifier}/distance/{other}` |
| `objects.resolve(identifiers=)` | `POST /objects/resolve` |
| `objects.members(identifier)`, `objects.parents(identifier)` | `GET /objects/{identifier}/members`, `/parents`, paged |
| `objects.solutions(identifier)` | `GET /objects/{identifier}/solutions` |
| `objects.system(identifier)` | `GET /objects/{identifier}/system` |
| `objects.cone(identifier, radius=)` | `GET /objects/{identifier}/cone`, paged |
| `objects.classifications(identifier)` | `GET /objects/{identifier}/classifications` |
| `objects.exoplanet_candidates(identifier)` | `GET /objects/{identifier}/exoplanet-candidates` |
| `sky.nearby(ra=, dec=, distance=, radius=)` | `GET /sky/nearby`, paged |
| `sky.cone(ra=, dec=, radius=)` | `GET /sky/cone`, paged |
| `sky.match(positions=, radius=)` | `POST /sky/match` |
| `stars.search(...)`, `stars.bright(...)` | `GET /stars`, `/stars/bright`, paged |
| `stars.all()` | `GET /stars/all`: the bytes of an Arrow IPC stream (`pyarrow.ipc.open_stream`) |
| `exoplanets.search(...)` | `GET /exoplanets`, paged |
| `exoplanets.all()` | `GET /exoplanets/all`: the bytes of an Arrow IPC stream |
| `exoplanets.candidates(...)` | `GET /exoplanets/candidates`, paged |
| `exoplanets.candidate(id)` | `GET /exoplanets/candidates/{id}` |
| `catalogs.list()`, `catalogs.get(id)` | `GET /catalogs`, `/catalogs/{id}` |
| `catalogs.record(id, key)` | `GET /catalogs/{id}/records/{key}` |
| `catalogs.cone(id, ra=, dec=, radius=)` | `GET /catalogs/{id}/cone`, paged |
| `types.list()`, `types.get(otype)` | `GET /types`, `/types/{otype}` |
| `names.complete(q=)` | `GET /names` |
| `account.get()` | `GET /account` |
| `api_keys.get(id)`, `api_keys.revoke(id)` | `GET`, `DELETE /api-keys/{id}` |

`astro.request(operation_id, path=, query=, body=)` reaches any operation by its operationId
(`astro.request("getType", path={"otype": "LP?"})`), untyped. Creating and listing keys belong
to the website (they need a signed-in person), so they have no method.

## Values

- **Responses** are the API's JSON as dicts, typed by `arcosmos.types` (TypedDicts, so a type
  checker knows every field): unrounded and unconverted, with every uncertainty, limit,
  reference and source as published.
- **A quantity** in a query or body is text with a unit, as the API takes it (`"10 ly"`,
  `"30 arcsec"`), or an Astropy Quantity: `radius=3 * u.pc`. One in a unit the parameter takes
  is sent in it; one in another unit of the same kind is converted to the parameter's first
  (`0.01 * u.kpc` is sent in pc); one of another kind raises.
- **Numbers** are sent in full, never in exponent form, and lists joined with commas.
- **`quantity(measurement)`** makes a `Measured` of a measurement (or a derived value, a
  distance, a parallax): `value`, an Astropy Quantity, with its `uncertainty` and `limit`
  beside it, since a Quantity holds no uncertainty.
  - The uncertainty keeps its published form: `Symmetric(sigma)`, `Asymmetric(plus, minus)`,
    `Percentiles(p16, p84)`, or the `ErrorEllipse(major, minor, angle)` SIMBAD gives a proper
    motion. `.sigma` is the symmetric error, else None.
  - Logarithmic values keep Astropy's logarithmic units: `log10(cm/s^2)` is `dex(cm / s2)`,
    with its error in dex, and a magnitude is a `Magnitude`. A label (a spectral type) raises.
  - `.to(unit)` converts the value and its uncertainty together, as `@arcosmos/astronomy`
    does, and is tested on the same cases:
    - Between linear units, or between logarithmic ones, an error scales with the value.
    - Between a logarithm and its unit (`log10(L_sun)` and `L_sun`, or `mag` and `dex` and a
      plain number) the map isn't linear, so each end of the error converts: a symmetric error
      becomes an `Asymmetric` one, exactly, and percentiles convert as points.
      `log10(L_sun)` 5.25 ± 0.1 is 177,828 +46,044 −36,574 L_sun.
    - A magnitude runs the other way: to or from one, plus and minus swap, as do the
      percentiles and an upper and a lower limit.
    - A ValueError for a value, or an end of its error, at zero or below going into a
      logarithm, and for an error ellipse going into or out of one.
- **A bound has no uncertainty**, so a `Measured` is refused as a query value: pass its
  `.value`.
- **`unit(text)`** is the Astropy unit for a unit as the API writes it. Astropy reads most as
  they are; `ly` is `lyr`, `log10(X)` is `dex(X)`, and `S_earth` (Earth's insolation, 1361
  W/m², the IAU's nominal value) is defined here.
- **`sky_coord(position, **kwargs)`** makes an Astropy SkyCoord in ICRS, its `obstime` the
  position's epoch, a Julian year in TT. Give it `distance`, `pm_ra_cosdec`, `pm_dec` and
  `radial_velocity`, chosen from the object's measurements, to move it with
  `apply_space_motion`. A SkyCoord holds no uncertainties, so pass each Measured's `.value`.

## Pages

A paged route returns its first page as the API sends it, and iterating gives every result,
following `metadata.page.next_cursor` with the same query:

```python
page = astro.stars.search(distance_max="10 pc", sort="distance")  # a Page
page.response  # the page as the API sent it; page.data, page.total, page.next_cursor
for star in page: ...  # every star, this page first
for response in page.pages(): ...  # every page
```

The async client's paged methods return an `AsyncPaged`, sent only when awaited or iterated:
`await` it for the first page, or `async for` over it for every result. The first page is
asked for once.

## Errors

An error the API answers with is an `ArcosmosError`: its HTTP `status`, the API's `code` and
`message`, and the `details` that code carries. Each documented code has a subclass in
`arcosmos.errors`, with its details typed:

```python
from arcosmos import AmbiguousIdentifierError, NotFoundError

try:
    astro.objects.get("tau CMa")
except AmbiguousIdentifierError as e:  # a 300
    e.details["candidates"]
except NotFoundError as e:
    e.details and e.details["suggestions"]  # "Did you mean"
```

- A code the API added after this SDK was built arrives as an `ArcosmosError` with that
  code. An answer that isn't the API's (a proxy's) has the code `http_<status>`.
- **Retries:** a `rate_limited` 429 waits out its `Retry-After` (up to 60 s) and tries again,
  as do 502, 503 and 504 and a failed connection, with backoff, up to `max_retries` (2). A
  spent monthly quota (`QuotaExceededError`) and a 500 are raised at once.
- **No answer** is an `ArcosmosConnectionError`, `timed_out` when an attempt ran past
  `timeout` (60 s, as httpx counts it).
- **`astro.quota`** is the month's `limit`, `remaining` and `resets_at`, from the last response
  that carried them (keys on a plan do; first-party keys have no quota).

## Options

```python
Arcosmos(
    api_key=...,      # default: the ARCOSMOS_API_KEY environment variable
    base_url=...,     # default: https://api.arcosmos.space/api/v1
    timeout=60.0,     # seconds, per attempt
    max_retries=2,
    http_client=...,  # your own httpx.Client (httpx.AsyncClient for AsyncArcosmos)
)
astro.with_options(timeout=5, max_retries=0).objects.get("Vega")  # a copy, same connection
```

Close a client with `close()` (`await astro.close()` when async), or use it as a context
manager. A client passed in as `http_client` is left open.

## The contract

`src/arcosmos/types.py`, `errors.py`, `_operations.py` and `_resources.py` are generated from
`packages/sdk/openapi.json`, the document the API's source serves, by `scripts/generate.py`.
After changing a route or schema in `api/`, run `pnpm --filter @arcosmos/sdk generate`, then
`uv run python scripts/generate.py` here, and commit all of it; `tests/test_generated.py`
fails until then. The generator refuses a JSON Schema keyword it doesn't know, and an
operation with no method (name it in `METHODS`, or list it in `WEBSITE_ONLY`).

## Tests

`uv run pytest`: the clients against a fake API (URLs, queries, bodies, retries, errors,
pages, the quota, cancelling), the helpers against Astropy, a check that every operation has
a method, paged exactly where the API pages, and that the generated modules are current.
`uv run mypy` checks the package, the generator and the tests in strict mode, including
`tests/test_types.py`, which asserts what the methods are typed as.

## License

Apache License 2.0, in `LICENSE`. The rest of the Arcosmos repository is under other licenses:
its `LICENSING.md` lists them.
