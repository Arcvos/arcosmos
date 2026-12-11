# Arcosmos

One API for public astronomical data.

Public astronomical data is spread across Gaia, SIMBAD, VizieR, the NASA Exoplanet Archive and
many smaller archives. To use it, you learn each archive's query language and schema, then match
up identifiers, units and formats by hand. Arcosmos hosts the most-used catalogs itself and serves
them through one API, so you ask for a star by name and don't need to know which archive holds
the answer.

- **Website and apps:** [arcosmos.space](https://arcosmos.space)
- **API reference:** [arcosmos.space/docs/api](https://arcosmos.space/docs/api)
- **Guides:** [arcosmos.space/docs/guides](https://arcosmos.space/docs/guides): getting started,
  the two SDKs, and a guide for each thing the API does.
- **API keys:** [arcosmos.space/api-keys](https://arcosmos.space/api-keys). Sign in with Google or
  GitHub. The free plan allows 10,000 requests a month.

## What the API does

- **Finds any object by name.** It takes a common name, a designation or an id, and searches our
  own identifiers and SIMBAD's, about 70 million. It returns the object with every source's
  measurements, each with its unit, uncertainty, reference and catalog release.
- **Serves every Gaia source.** That is all 1.8 billion sources of Gaia DR3 and 2.0 billion of
  DR4, read from our own copy, not queried upstream.
- **Searches in 3D.** It lists the stars within a distance of any star or point (`10 ly`, `3 pc`),
  to about 100 pc from the Sun, from the CNS5 and GCNS catalogs.
- **Searches the sky.** Cone search, and cross-matching of up to 100 positions at once, with each
  star moved by its proper motion to the epoch you give.
- **Searches exoplanets.** It searches the NASA Exoplanet Archive by distance, radius, mass,
  period, temperature, insolation, discovery method and year, and returns every published
  parameter set for a planet or host star.
- **Gives records as published.** It returns catalog rows as published, with each catalog's
  license, citation and column documentation.

```sh
curl -H "Authorization: Bearer $ARCOSMOS_API_KEY" \
  "https://api.arcosmos.space/api/v1/objects/Proxima%20Centauri/nearby?radius=10%20ly"
```

Every answer is `{ data, metadata }`, and `metadata.catalogs` names the catalogs it drew on.

- **v1 is stable.** Within `/api/v1`, changes only add routes, parameters and fields, never remove
  or rename them. The reference's Versioning section gives the policy in full.
- **Values are as published.** Uncertainties are never dropped or rounded. A value the API computes
  itself, such as a star's radius from its angular diameter and parallax, is marked as derived,
  with its method, its inputs, and an uncertainty propagated from theirs.

## The apps

The website's apps are ordinary clients of the same API, and each shows the API calls it made:
[object lookup](https://arcosmos.space/apps/lookup),
[planetary systems](https://arcosmos.space/apps/system),
[the stellar neighborhood in 3D](https://arcosmos.space/apps/neighborhood),
[an H–R diagram](https://arcosmos.space/apps/hr),
[star and planet sizes](https://arcosmos.space/apps/sizes),
[constellations](https://arcosmos.space/apps/constellations) and a
[batch name resolver](https://arcosmos.space/apps/resolve).

## The SDKs

The SDKs for TypeScript and Python have one method per API route, and are typed from the API's
own OpenAPI document. Both are version 0.x, so their surface may still change. The site has a
guide to each: [TypeScript](https://arcosmos.space/docs/guides/typescript) and
[Python](https://arcosmos.space/docs/guides/python).

- **TypeScript:** `npm install @arcosmos/sdk`. The plain name `arcosmos` is the same package.
- **Python:** `pip install "arcosmos[astropy]"`, from PyPI. The `astropy` extra is optional: it
  turns values into Astropy quantities and coordinates.

```ts
import { Arcosmos, quantity } from '@arcosmos/sdk'

const astro = new Arcosmos() // reads ARCOSMOS_API_KEY

for await (const star of astro.objects.nearby('Sun', { radius: '10 ly', has_planets: true })) {
  console.log(star.object?.canonical_name, quantity(star.distance, 'length').to('ly').toString())
}
```

```python
from arcosmos import Arcosmos, quantity

astro = Arcosmos()  # reads ARCOSMOS_API_KEY

for star in astro.objects.nearby("Sun", radius="10 ly", has_planets=True):
    print(star["object"]["canonical_name"], quantity(star["distance"]).to("ly"))
```

Two libraries on npm support them, and need no key:

- **[`@arcosmos/astronomy`](packages/astronomy):** units, quantities with uncertainties, sky
  frames, star motion and time scales, checked against Astropy.
- **[`@arcosmos/erfa`](packages/erfa):** ERFA, the library behind Astropy's time and coordinate
  math, translated to TypeScript as the other packages need it.

Each package's README covers it in full.

## What's in this repo

| Path | What it is |
| --- | --- |
| [`api/`](api) | The API: Hono on Cloudflare Workers, reading PostgreSQL and the Gaia tiles on R2 |
| [`frontend/`](frontend) | The website and its apps: TanStack Start and React on Workers |
| [`packages/`](packages) | The SDKs and libraries above |
| [`ingest/`](ingest) | Python jobs that load the catalogs, harvest SIMBAD and build the Gaia tiles |
| [`db/`](db) | PostgreSQL migrations |
| [`monitor/`](monitor) | A Worker that checks production every five minutes |

The classroom labs are kept in a separate private repository. Without them, the site builds and
runs with no labs.

[AGENTS.md](AGENTS.md) is the detailed guide to how all of it works, and
[ARCHITECTURE_PROPOSAL.md](ARCHITECTURE_PROPOSAL.md) is the original design.

## Running it

You need Node 24, pnpm (the version `package.json` names) and [uv](https://docs.astral.sh/uv/) for
the Python parts. The tests run without a database:

```sh
pnpm install

# The API's test runner needs a connection string for each database binding, even unused.
export ARCOSMOS_TEST_NO_DB=1
export CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE=postgres://ci:ci@127.0.0.1:1/none
export CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE_FRESH=$CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE

pnpm test                                       # the API, the monitor and the packages
pnpm --filter frontend exec vp test run         # the website
uv --directory packages/python-sdk run pytest   # the Python SDK
```

Running the whole service takes more:

- **A PostgreSQL database** loaded by `pnpm ingest`, about 25 GB with SIMBAD
  ([ingest/README.md](ingest/README.md)).
- **The Gaia tiles in an R2 bucket of your own,** named in `api/wrangler.jsonc`. The DR3 tiles are
  about 205 GB and the DR4 tiles larger. `pnpm ingest gaia-tiles` and `gaia-dr4-tiles` build them.
- **Local settings** in `api/.dev.vars` and `frontend/.dev.vars`.

Then `pnpm dev` starts the API on port 8787 and the site on port 3000. AGENTS.md describes each
setting.

## Data and credit

The data the API serves comes from its catalogs: Gaia, SIMBAD, the NASA Exoplanet Archive, CNS5,
GCNS, Hipparcos, JMDC, JSDC and others. Each keeps its own license and citation. Every response
names the catalogs it used, with both, and `GET /catalogs` lists them all. If you use the data in
your work, cite the catalogs.

## Contributing

Bug reports and questions are welcome as issues. Pull requests are accepted for the Apache-2.0 and
BSD-3-Clause packages (`packages/`), under those packages' licenses. Contributions to the
AGPL-licensed parts will need a contributor license agreement, which isn't in place yet, so they
can't be accepted for now.

## License

The licenses differ by part of the repo:

- **The service** (the API, website, ingestion, migrations and monitor) is under the GNU Affero
  General Public License, version 3 only ([LICENSE](LICENSE)).
- **The SDKs and `@arcosmos/astronomy`** are under Apache-2.0.
- **`@arcosmos/erfa`** keeps ERFA's BSD 3-Clause license.

The licenses cover the code, not the Arcosmos name or logo. [LICENSING.md](LICENSING.md) gives the
details, along with the licenses of the third-party data and images in the repo.
