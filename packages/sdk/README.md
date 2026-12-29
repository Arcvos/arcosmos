# @arcosmos/sdk

The Arcosmos API from TypeScript. Its methods mirror the API's routes, its types come from
the API's own OpenAPI document, and it returns the API's JSON exactly as sent. Helpers turn the
values into `@arcosmos/astronomy`'s quantities and coordinates. Runs in Node, Deno, Bun, a
Worker or a browser (anywhere with `fetch`). Version 0.x: the surface may still change.

```sh
npm install @arcosmos/sdk
```

It is also published under the plain name `arcosmos`, which re-exports it whole at the same
version, so `npm install arcosmos` gives the same client.

```ts
import { Arcosmos, quantity, skyCoord } from '@arcosmos/sdk'

const astro = new Arcosmos() // reads ARCOSMOS_API_KEY, or new Arcosmos({ apiKey })

const { data: proxima } = await astro.objects.get('Proxima Centauri')
skyCoord(proxima.position!).galactic.toString() // "313.926 -1.91776"
const parallax = proxima.measurements.find((m) => m.quantity === 'parallax')!
quantity(parallax, 'angle').to('arcsec') // its error converted with it

for await (const star of astro.objects.nearby('Sun', { radius: '10 ly', has_planets: true })) {
  console.log(star.object?.canonical_name, quantity(star.distance, 'length').to('ly').toString())
}
```

Get a key at https://arcosmos.space/api-keys. Keep it on a server: a key in code a browser
downloads is anyone's. The [TypeScript guide](https://arcosmos.space/docs/guides/typescript)
walks through the client, and the [other guides](https://arcosmos.space/docs/guides) through
what the API does.

## The methods

One method per route, named and grouped as the API's paths are. Path parameters come first,
then the query or body with the API's own names (snake_case), then options for the request.
The [API reference](https://arcosmos.space/docs/api) documents every parameter and field,
and the same text is on each type here.

| Method | Route |
| --- | --- |
| `objects.get(identifier)` | `GET /objects/{identifier}` |
| `objects.planets(identifier)` | `GET /objects/{identifier}/planets` |
| `objects.nearby(identifier, { radius })` | `GET /objects/{identifier}/nearby`, paged |
| `objects.distance(identifier, other)` | `GET /objects/{identifier}/distance/{other}` |
| `objects.resolve({ identifiers })` | `POST /objects/resolve` |
| `objects.members(identifier)`, `objects.parents(identifier)` | `GET /objects/{identifier}/members`, `/parents`, paged |
| `objects.solutions(identifier)` | `GET /objects/{identifier}/solutions` |
| `objects.system(identifier)` | `GET /objects/{identifier}/system` |
| `objects.cone(identifier, { radius })` | `GET /objects/{identifier}/cone`, paged |
| `objects.classifications(identifier)` | `GET /objects/{identifier}/classifications` |
| `objects.exoplanetCandidates(identifier)` | `GET /objects/{identifier}/exoplanet-candidates` |
| `sky.nearby({ ra, dec, distance, radius })` | `GET /sky/nearby`, paged |
| `sky.cone({ ra, dec, radius })` | `GET /sky/cone`, paged |
| `sky.match({ positions, radius })` | `POST /sky/match` |
| `stars.search(query)`, `stars.bright(query)` | `GET /stars`, `/stars/bright`, paged |
| `stars.all()` | `GET /stars/all`: the Response, an Arrow IPC stream |
| `exoplanets.search(query)` | `GET /exoplanets`, paged |
| `exoplanets.all()` | `GET /exoplanets/all`: the Response, an Arrow IPC stream |
| `exoplanets.candidates(query)` | `GET /exoplanets/candidates`, paged |
| `exoplanets.candidate(id)` | `GET /exoplanets/candidates/{id}` |
| `catalogs.list()`, `catalogs.get(id)` | `GET /catalogs`, `/catalogs/{id}` |
| `catalogs.record(id, key)` | `GET /catalogs/{id}/records/{key}` |
| `catalogs.cone(id, { ra, dec, radius })` | `GET /catalogs/{id}/cone`, paged |
| `types.list()`, `types.get(otype)` | `GET /types`, `/types/{otype}` |
| `names.complete({ q })` | `GET /names` |
| `account.get()` | `GET /account` |
| `apiKeys.get(id)`, `apiKeys.revoke(id)` | `GET`, `DELETE /api-keys/{id}` |

`astro.request(operationId, { path, query, body })` reaches any operation by its operationId,
typed the same way. Creating and listing keys belong to the website (they need a signed-in
person), so they have no method.

## Values

- **A quantity** in a query is text with a unit, as the API takes it (`'10 ly'`, `'30 arcsec'`),
  or a `Quantity` of the right kind: `{ radius: q(3, 'pc') }`. The types allow only the units
  the parameter takes; a Quantity in another unit of its kind is converted (`q(0.01, 'kpc')`
  is sent in pc). A bound has no uncertainty, so a Quantity with one is refused.
- **Numbers** are sent in full, never in exponent form, and lists joined with commas.
- **Responses** are the API's JSON, unrounded and unconverted, with every uncertainty, limit,
  reference and source as published. Nothing is parsed into objects for you.
- **`quantity(measurement, kind?)`** makes a `Quantity` of a measurement, with its limit and
  its uncertainty in the form published: symmetric, asymmetric, percentiles, or the error
  ellipse SIMBAD gives a proper motion. With a kind (`'angle'`), the type says so and it is
  checked. A label (a spectral type) throws.
- **`skyCoord(position, motion?)`** makes a `SkyCoord` in ICRS, its `obstime` the position's
  epoch as a Julian year in TT. Give it a distance or parallax, proper motions and a radial
  velocity, chosen from the object's measurements, to move it with `applySpaceMotion`. A
  SkyCoord takes no uncertainties yet, so pass plain values, such as `q(768.07, 'mas')`.

## Pages

A paged route returns a `Paged`. Await it for the first page, as the API sends it, or iterate
it for every result, which follows `metadata.page.next_cursor` with the same query:

```ts
const page = await astro.stars.search({ distance_max: '10 pc', sort: 'distance' })
page.metadata.page.total // how many there are

for await (const star of astro.stars.search({ distance_max: '10 pc' })) { ... }
for await (const page of astro.stars.search({ distance_max: '10 pc' }).pages()) { ... }
```

Nothing is sent until it is awaited or iterated, and the first page is asked for once.

## Errors

An error the API answers with is an `ArcosmosError`: its HTTP `status`, the API's `code` and
`message`, and the `details` that code carries. `is(code)` narrows them:

```ts
try {
  await astro.objects.get('tau CMa')
} catch (e) {
  if (e instanceof ArcosmosError && e.is('ambiguous_identifier')) e.details.candidates // a 300
  if (e instanceof ArcosmosError && e.is('not_found')) e.details?.suggestions // "Did you mean"
}
```

- A code the API added after this SDK was built still arrives, as a string `is` doesn't know.
  An answer that isn't the API's (a proxy's) has the code `http_<status>`.
- **Retries:** a `rate_limited` 429 waits out its `Retry-After` (up to 60 s) and tries again,
  as do 502, 503 and 504 and a failed connection, with backoff, up to `maxRetries` (2). A spent
  monthly quota (`quota_exceeded`) and a 500 are thrown at once.
- **No answer** is a `ConnectionError`, `timedOut` when the request ran past `timeout`
  (60 s per attempt).
- **`astro.quota`** is the month's `limit`, `remaining` and `resetsAt`, from the last response
  that carried them (keys on a plan do; first-party keys have no quota).

## Options

```ts
new Arcosmos({
  apiKey,          // default: the ARCOSMOS_API_KEY environment variable
  baseUrl,         // default: https://api.arcosmos.space/api/v1
  fetch,           // default: the global fetch
  maxRetries: 2,
  timeout: 60_000, // milliseconds, per attempt
})
astro.objects.get('Vega', { signal, timeout, maxRetries }) // per request
```

## The contract

`src/api.ts` (the types and the operation table) is generated from `openapi.json`, which is
the document the API's source serves. After changing a route or schema in `api/`, run
`pnpm --filter @arcosmos/sdk generate` and commit both; `test/openapi.test.ts` fails until
then. The generator (`scripts/openapi-types.ts`) refuses a JSON Schema keyword it doesn't
know, rather than typing it loosely.

## Tests

`pnpm --filter @arcosmos/sdk test`: the client against a fake fetch (URLs, queries, bodies,
retries, errors, pages, the quota), the helpers against `@arcosmos/astronomy`, a check that
every operation has a method, paged exactly where the API pages, the types (`tsc` checks
`test/types.test.ts`), and the contract against the API's source.

## License

Apache License 2.0, in `LICENSE`. The rest of the Arcosmos repository is under other licenses:
its `LICENSING.md` lists them.
