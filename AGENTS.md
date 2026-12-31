# Arcosmos

A modern, unified API and research platform for astronomical data. Full business context lives in
[BUSINESS_PROPOSAL.md](frontend/private/docs/BUSINESS_PROPOSAL.md), in the private repo (see The
private repo, under Repo layout). Read it before making product or scope decisions.

## The idea

Public astronomical data is spread across NASA, ESA, SIMBAD, VizieR, Gaia, and many smaller archives.
Using it means learning ADQL/TAP and each archive's schema, then reconciling identifiers, units, and
formats by hand. Arcosmos hosts the most-used data on its own infrastructure, fetches the rest on
demand, and exposes everything through one API, handling source discovery, query translation,
retrieval, normalization, cross-matching, and enrichment.

> The opportunity is not to own astronomical data. It is to become the easiest and most powerful way
> to access and work with it.

The developer experience, as the TypeScript SDK (`packages/sdk`) gives it:

```ts
await astro.objects.nearby("Proxima Centauri", { radius: "10 ly" });
await astro.objects.planets("TRAPPIST-1");
await astro.exoplanets.search({ distance_max: "50 ly", insolation_flux_max: "2 S_earth" });
await astro.objects.get("Andromeda Galaxy");
```

Users should not need to know which database holds the answer. Advanced users must still be able to
reach underlying query capabilities, original measurements, and source metadata.

## Products

Both products share one underlying infrastructure.

- **A. Astronomy API (build first):** object resolution, star/galaxy/exoplanet discovery, 3D spatial
  and proximity queries, cross-catalog matching, normalized properties, observation and archive
  discovery, TypeScript and Python SDKs.
- **B. Research Platform (later, institutional):** advanced query tools, persistent shareable
  datasets, large-scale catalog processing, reproducible workflows, query history and provenance,
  team collaboration, private deployments.

## Current focus

Start narrow: stars, exoplanets, object resolution, and spatial queries.

- **MVP sources:** Gaia, SIMBAD, VizieR, NASA Exoplanet Archive.
- **MVP capabilities:** object resolution, catalog aggregation, cross-matching, 3D spatial queries.
- **First customers:** university researchers and astronomy grad students, via free pilots. Expand to
  observatories, then agencies (NASA, ESA, JAXA), only after researchers show real productivity gains
  and willingness to pay.

## Engineering principles

- **Own the data layer where it counts.** Depending on live upstream queries leaves us exposed to
  their rate limits and availability, but storing terabytes at the start is not financially sensible.
  So the most-used data lives on our own systems, in tiers (see Architecture). Use existing standards
  (TAP, ADQL, Cone Search, DataLink) where they help, and complement scientific infrastructure rather
  than competing with it.
- **Scientific accuracy comes first.** Preserve measurement uncertainties. Never silently drop or
  round them during normalization.
- **Every value is traceable.** Keep provenance and source attribution through the whole pipeline so
  results are reproducible.
- **One consistent shape.** Canonical object identity, and consistent schemas, units, and formats
  across providers.
- **Keep upstreams out of the common request path.** Ingestion from providers must be reliable.
  Common queries run against our own data, and anything fetched upstream is throttled and cached.
- **Own the spatial index.** A searchable Gaia index should serve proximity searches without
  repeatedly querying external archives.
- **Public data stays accessible.** Revenue comes from infrastructure and productivity (institutional
  licensing, managed compute), not from gating the data.

## Architecture (proposed)

Full design: [ARCHITECTURE_PROPOSAL.md](ARCHITECTURE_PROPOSAL.md). Apart from the decisions below, it
is still the original idea and is not binding. Any part may change as we learn, and the code wins
where it disagrees with this section. Add infrastructure when a real need justifies it, not because
it is listed here.

The first deliverable is a reliable pipeline, not a distributed platform: ingest multiple sources,
normalize them into one internal model, resolve object identities, and expose the result through a
clean public API.

### Decisions made

- **TanStack Start on Workers** is the frontend, with React and TanStack Query, chosen for SSR and
  SEO. Hono is the real API layer. Server functions stay thin: they call Hono via RPC and relay the
  result.
- **Data is hosted in three tiers,** shown in the table below. Storing terabytes at the start is not
  financially sensible.
- **No Go to start.** Everything is TanStack Start and Hono. Introduce Go only once CPU intensity is a
  real bottleneck or Go would be a drastic benefit.
- **Gaia DR3 is hosted in full now, and DR4 follows.** SIMBAD took about 2 months to link Gaia DR2
  identifiers and over a year to link EDR3's, so DR3 IDs stay the ones in use for a while after
  DR4. `pnpm ingest gaia-tiles` builds the DR3 subset on R2 from the public HATS copy (about
  205 GB). The current build is `catalogs/gaia/dr3/v2`.
  - The HATS copy holds 511,038 sources three times, so a build keeps one row per `source_id`
    and holds DR3's 1,811,709,771 sources. Its doubles were rounded in their last digits on
    import, and are kept as it holds them (`ingest/README.md`, Gaia DR3 subset).
  - DR4 (December 2, 2026) has a source list independent of DR3's. It is stored apart, as the
    catalog `gaia-dr4`: core tiles of `gaia_source` (2.0 billion sources, 44 columns) and an
    aligned companion of astrophysical parameters from `ap_xp`, both read from ESA's bulk
    Parquet by `pnpm ingest gaia-dr4-tiles`. The current builds are `catalogs/gaia/dr4/v1`
    (267 GB), `catalogs/gaia/dr4-ap/v1` (163 GB) and the DR3-to-DR4 links
    `catalogs/gaia/dr4-links/v1` (558 MB); the API reads them (see Gaia DR4, under Objects).
    Its exoplanet candidates and the solutions behind them are in PostgreSQL instead
    (`pnpm ingest gaia-dr4-candidates`; Exoplanets, under the API).
    **[GAIA_DR4.md](GAIA_DR4.md) is the full plan:** what we take, how it's built, the
    identity rules, how the apps use it, and the warnings it needs.
  - DR4's `dr3_neighbourhood` table links its sources to DR3's, and so to SIMBAD, from day one.
    DR4 is the default for Gaia-only stars: a DR3 id resolves to its probable DR4 match.
  - Never join on a bare `source_id` across releases: the same number can name different sources.
  - Gaia data are CC BY-NC 3.0 IGO. ESA requires authorisation (`data.licences@esa.int`) before
    commercial use, which the paid API is. Not yet requested.
- **SIMBAD is harvested, not queried per request.** It has no bulk download, and request-time TAP
  queries would hit its rate limits at scale. `pnpm ingest simbad` harvests its TAP service once in
  full, then only what changed (about 5% of objects a month), into PostgreSQL. SIMBAD is ODbL 1.0, so
  this is permitted with attribution (see SIMBAD's share-alike term, under Open decisions).

| Tier               | Data                                                                       | Where                          |
| ------------------ | -------------------------------------------------------------------------- | ------------------------------ |
| Hosted in full     | NASA Exoplanet Archive, nearby stars, alias index, SIMBAD (objects, identifiers, types, hierarchy), popular small VizieR catalogs, Gaia DR4's exoplanet candidates with their solutions | PostgreSQL |
| Hosted as a subset | Every Gaia DR3 row, 33 columns including errors and correlations; every Gaia DR4 `gaia_source` row, 44 columns plus a companion of 56 astrophysical-parameter columns, and the DR3-to-DR4 links | R2, HATS Parquet               |
| Fetched on demand  | Other Gaia columns, SIMBAD measurements and bibliography, names newer than the last SIMBAD sync, long-tail VizieR catalogs | Upstream, throttled and cached |

```text
Browser                         External API clients
   |                                    |
TanStack Start (SSR on Workers)         |
   |  RPC                               |
   +----------------+-------------------+
                    |
Hono API on Cloudflare Workers (single API entry point)
        |
        +-- Cache API       rolling public responses (KV for name-to-ID lookups)
        +-- PostgreSQL      aliases, SIMBAD, small hosted catalogs, nearby stars, metadata, provenance
        +-- Cloudflare R2   Gaia subset as HATS Parquet, retained raw files
        +-- Upstreams       on demand only, throttled and cached

Background:  ingestion jobs, coordinated by Cloudflare Queues
Later:       Go services, DuckDB or other analytical engine, Redis / Valkey, advanced spatial indexing
```

### Core design ideas

- **Upstream fetches are the exception.** Only data we don't hold goes upstream. A miss on an all-rows
  dataset like Gaia means not found. Fetches that can't finish within a request go through a queue and
  return a job ID. Customer traffic must not depend on a single upstream account.
- **Gaia reads must fit in a Worker.** Workers get 128 MB per isolate, shared across concurrent
  requests. Compute tiles in the Worker from a small partition map in R2 (PostgreSQL is not a file
  index), range-read only the needed row groups, and cap rows per response. A `source_id` encodes its
  HEALPix pixel, but a source can sit outside that pixel, so ID lookups also check neighboring tiles.
- **3D search is not a HEALPix query.** A sphere around a nearby star spans the whole sky, so these
  use a nearby-stars table in PostgreSQL. Distant targets use a cone plus a parallax filter.
- **One public API.** The frontend (through server functions and RPC) and external developers use the
  same versioned API (`/api/v1/objects`, `catalogs`, `sky`, `queries`, `projects`, `account`,
  `api-keys`). It must not reveal internal services or upstream providers.
- **Hono stays light.** It owns auth, API keys, validation, rate limits, and metering, and reaches
  PostgreSQL directly, likely through Hyperdrive. Expensive work belongs in database queries,
  precomputed indexes, and background jobs, not in request handlers.
- **Raw and normalized stay separate.** R2 keeps source files for catalogs hosted in full, where
  licensing permits. Gaia source files are discarded after processing, and the release, ingestion
  version, and checksums are recorded so the subset can be rebuilt. Respect upstream terms, rate
  limits, and redistribution conditions.
- **Long work is asynchronous.** Bulk queries, exports, and cross-matches run as jobs with IDs,
  status, retries, and stored results. They must never block ordinary API requests.
- **Caching is only an optimization.** The API caches its data responses with the Cache API for 7
  days (see Response cache, below). Keep KV for name-to-ID lookups. Correctness cannot depend on
  it. Keys name the data release (`gaia-dr3`, not `gaia_v1`), and private data never enters
  shared caches.
- **Large results use cursor pagination,** never large OFFSETs.

### Data model and ingestion

Keep these concepts distinct:

- `astronomical_objects`: canonical entity with a stable internal ID independent of any catalog. Only
  objects that are named, resolved, or matched get a row, not all 1.8 billion Gaia sources.
- `object_identifiers`: normalized aliases with confidence. Resolution is a first-class subsystem,
  not string comparison. SIMBAD's ~70 million identifiers stay in `simbad.ident` rather than being
  copied here; resolution and matching search both. The SIMBAD tables take roughly 20-25 GB, beyond
  a free PostgreSQL tier.
- `catalogs` and `catalog_releases`: every result must trace back to a specific release.
- `catalog_records`: source rows. Large catalogs may live in Parquet instead of PostgreSQL.
- `measurements`: value, unit, uncertainty, source, and observational context. Don't imply that
  measurements from different sources are interchangeable.

Identity can be ambiguous, so the model keeps competing candidates, confidence, and match method.
Coordinate matching must account for frame, epoch, proper motion, and positional uncertainty.

Ingestion is resumable, idempotent, and versioned: discover release, download, validate, normalize,
load to staging or a new dataset version, build indexes, validate again, then publish atomically.
Never overwrite an active catalog during an import. Bulk loads exceed what a Worker can do, so they
need TypeScript or Python batch jobs outside Workers, and where those run is still open. The Gaia job
handles one source file at a time and discards it, so terabytes are never stored.

### Proposed roadmap

1. **Core:** TanStack Start app, Hono API, PostgreSQL, R2, object and identifier schema, Exoplanet
   Archive ingestion, Gaia DR3 subset, basic resolution, standard response format.
2. **Catalog expansion:** Gaia DR4 subset once its bulk format is published, nearby-stars table,
   popular VizieR catalogs, release management, provenance, coordinate lookup, cone search.
3. **Processing:** dedicated ingestion jobs, cross-matching, async queries, analytical engine if
   justified. Add Go here only if CPU has become a real bottleneck.
4. **Production API:** API keys, metering, rate limits, public docs, observability, cache.
5. **Scale:** partitioning, replicas, and new services, driven by measured workloads.

**Open decisions**, to settle with real imports and benchmarks: PostgreSQL provider, analytical
engine, where ingestion runs, job coordination,
resolution strategy beyond shared IDs, and which VizieR catalogs to host.

**Decided: SIMBAD's share-alike term is met by the public code, not dumps** (the user,
2026-12-30). A public database derived from SIMBAD, our name index included, must be offered
under the ODbL (section 4.4). Section 4.6(b) accepts "the method of making the alterations to the
Database (such as an algorithm), including any additional Contents": the ingest code, the
migrations and the curated files, all in this public repo. `/sources/simbad` says so.

- So the code that makes the SIMBAD-derived part, and any data we add to it by hand, must stay
  public. If either ever can't be, we owe a dump of that part instead.
- Keep `source_catalog_id` on every row, so the SIMBAD-derived part stays separable.

**Decided:** cone search on PostgreSQL positions uses HEALPix indexing, not PostGIS. This matches
the Gaia tiles, which are HEALPix too. It is a hybrid, built as follows:

- **SIMBAD's own pixel.** Most positions use `simbad.basic.hpx`, SIMBAD's NESTED order-10 pixel.
  It's indexed per release, and our calculation matches it on a 3,000-object sample.
- **Our fallback.** `sky_index_fallback` holds pixels we compute with cdshealpix for the positions
  SIMBAD's index misses (about 18.7k, listed under the Spatial endpoints below).
- **Pixel and position stay paired.** Each pixel is filtered on the exact position it was computed
  from.

**Settled by building:** ingestion is Python (`ingest/`); hosted catalogs get one table per release
behind a view; the Gaia subset's columns and file layout are in ARCHITECTURE_PROPOSAL.md section 7.2;
SIMBAD is harvested over TAP with deltas by `update_date` (`ingest/src/arcosmos_ingest/sources/simbad.py`).

**Unconfirmed, ask ESA and CDS directly:** Gaia's limits for authenticated accounts. SIMBAD's
license is settled (ODbL 1.0, stated on its homepage), but tell CDS about the harvest and ask
whether they offer a bulk dump or the replication feed their mirrors use. Also ask CDS:

- **Missing HEALPix numbers.** 18,404 SIMBAD objects have a position but no `hpx`. Every one is an
  older record (oid below 8.6M), live SIMBAD matches our harvest exactly, and objects updated in
  2026 are still missing it. Is the gap deliberate?
- **Classification origins.** How should the origin text in `otypes` be read, for example
  `from basic data`, and the bibcode on `from id X ; bibcode=B`?

## Repo layout

pnpm workspace (`pnpm@12`) with three Workers packages and the npm packages, plus two Python
projects (uv): ingestion and the Python SDK.

| Path        | Stack                                                                 |
| ----------- | --------------------------------------------------------------------- |
| `api/`      | Hono on Cloudflare Workers, managed with Wrangler. `src/v1/` is the public API; `src/mcp/` is its MCP server; `src/auth.ts` is sign-in; `src/gaia/` reads Gaia tiles from R2 |
| `frontend/` | TanStack Start, React 19, Tailwind 4, built with Vite+ (`vp`, not `vite`) |
| `monitor/`  | A Worker on a cron trigger that checks production and emails alerts. See Operations |
| `packages/` | The npm packages: `@arcosmos/sdk` (the API client), `arcosmos` (the same, under its plain name), `@arcosmos/astronomy` (units, quantities, angles, frames, time) and `@arcosmos/erfa` (ERFA in TypeScript); and `python-sdk`, the API client for Python (uv). See below |
| `ingest/`   | Python (uv): catalog loads, SIMBAD harvest, identity sync, Gaia tile builds. See `ingest/README.md` |
| `db/`       | PostgreSQL migrations, applied by `pnpm ingest migrate`               |
| `formal/`   | Models of behaviour that depends on timing, checked exhaustively with TLA-ts (`pnpm check:models`). See Formal models |
| `brand/`    | Logo master (`arcosmos-logo.png`). Favicons in `frontend/public/` are rendered from it by `uv run frontend/scripts/render-favicons.py` |
| `frontend/private/` | The private repo's checkout: the labs' content and the business docs. See below |

**The private repo** (`frontend/private/`, decided by the user on 2026-12-05). Everything else
is to be public.

- **What it holds:**
  - the labs' content (`labs/<id>/`: questions, keys, each lab's page wording; see Classroom);
  - the business docs (`docs/BUSINESS_PROPOSAL.md`, `docs/DATA_ECOSYSTEM_GAPS.md`).
- **Why under `frontend/`:** the labs import the site's code (`#/components/…`) and run on
  its test runner. Inside the frontend package, their imports, types, lint and tests work
  with no configuration.
- **A clone of the public repo has no `frontend/private/`, and still builds, tests and runs.**
  The site finds labs by glob (`src/lib/labs.ts`), so it simply has none. The H–R diagram's
  pointer to its lab hides, and `/labs` says there are none.
- **The frontend's deploy refuses to run without it** (`scripts/check-labs.mjs`), since it
  would take the labs off the site. `ARCOSMOS_DEPLOY_WITHOUT_LABS=1` deploys without them on
  purpose.
- **The repos:**
  - this one is `github.com/Arcvos/arcosmos`;
  - the private one is `github.com/Arcvos/arcosmos-private`, cloned with
    `git clone https://github.com/Arcvos/arcosmos-private.git frontend/private`. This repo
    ignores the folder.
- **Split on 2026-12-05.** The labs' and docs' history moved to the private repo, and
  `git filter-repo` removed it from this repo's history, giving every commit a new hash. The
  history before then, private content included, stays in the private archive
  `AustinDavisTech/arcosmos`. Commit hashes cited from before the split are that history's.

**Licenses** (chosen by the user on 2026-12-05; [LICENSING.md](LICENSING.md) lists them):

- **The libraries are permissive:** `@arcosmos/astronomy`, `@arcosmos/sdk` and the Python SDK
  are Apache-2.0, each with its own `LICENSE`. `@arcosmos/erfa` keeps ERFA's BSD-3-Clause.
- **Everything else is `AGPL-3.0-only`** (the root `LICENSE`): the API, the website and apps,
  the monitor, ingestion, migrations and scripts. Each manifest's `license` field says which.
- **The code license covers code only.** Third-party data and media in the repo keep their own
  licenses (Gaia's sky map and test rows, NASA's maps, SIMBAD's magnitudes), listed in
  LICENSING.md. A new file of that kind gets a row there.
- **No outside contributions to the AGPL parts until there is a contributor license
  agreement.** The user owns all the AGPL code, which is what lets them keep the labs private,
  build a closed product on the engine and sell commercial licenses. Code merged from others
  without an agreement would bind them to the AGPL's terms for it. The Apache and BSD packages
  need no agreement.

**The npm packages** (`packages/`, for the `@arcosmos` npm org, claimed 2026-12-02): `erfa` (ERFA
translated to TypeScript), `astronomy` (quantities, frames and time, no key needed), `sdk`
(the API client) and `arcosmos` (the SDK under its plain npm name), plus the Python SDK
(`packages/python-sdk`). The plan, with what's decided
and what's open, is the Claude Doc
[Arcosmos npm packages: the plan](https://claude.ai/artifact/XVypeU5gv14pTGosaaipcK). Read it
(with the docs tools) before any package or SDK work. Where it and the code disagree, the code and
this file win.

- **Built so far** (steps 1 to 6 of the plan):
  - `@arcosmos/sdk` (`packages/sdk/README.md`), 0.x: the API client, on the user's choices of
    2026-12-04.
    - **It mirrors the API:** one method per route, grouped and named as its paths are
      (`objects.nearby` is `GET /objects/{identifier}/nearby`), path parameters first, then
      the query or body with the API's snake_case names. `request(operationId, …)` reaches any
      operation. Creating and listing keys need the website's session, so they have no method.
    - **Answers are the API's JSON as sent,** typed from its OpenAPI document. `quantity(m)`
      and `skyCoord(position)` turn values into `@arcosmos/astronomy`'s types on request, and a
      query takes a `Quantity` where it takes text with a unit.
    - A paged route returns a `Paged`: awaited, the first page; iterated, every result.
    - Errors are `ArcosmosError` (status, code, typed `details`), retried only for a rate
      limit's `Retry-After`, 502 to 504 and failed connections.
    - **Its types are generated, not written:** `src/api.ts` and `openapi.json` come from the
      API's source (`scripts/`, a generator of its own: openapi-typescript needs TypeScript 5).
      **After changing a route or schema in `api/`, description included, run
      `pnpm --filter @arcosmos/sdk generate`**, then the Python SDK's generator (below); the
      SDK's `test/openapi.test.ts`, which builds the document from `api/src`, fails until then.
    - Its first release is 0.1.0, under its plain name `arcosmos` too (Releases, below).
  - `arcosmos`, the Python SDK (`packages/python-sdk/README.md`), 0.x: the same client for
    Python, sync (`Arcosmos`) and async (`AsyncArcosmos`, on asyncio or trio), on httpx.
    Built 2026-12-04 on the recommendations the user accepted.
    - **It mirrors the API as the TypeScript SDK does:** the same methods (`api_keys` for
      `apiKeys`), path parameters first, then the query or body as keyword arguments. Answers
      are the API's JSON, typed by TypedDicts (`arcosmos.types`). Each error code has a class
      (`arcosmos.errors`, such as `NotFoundError`) with its `details` typed.
    - **Astropy is optional** (the `astropy` extra). `quantity(m)` gives a `Measured`: an
      Astropy Quantity with its uncertainty and limit beside it, since a Quantity holds none.
      The uncertainty keeps its form: symmetric, asymmetric, percentiles, or the error ellipse
      SIMBAD gives a proper motion. `.to()` converts it as `@arcosmos/astronomy`'s `to()` does,
      log10 of a unit to the unit by each end of its error, and is tested on the package's
      Astropy fixture. `sky_coord(position)` gives a SkyCoord at the position's epoch, and a
      query takes a Quantity where it takes text with a unit. `unit()` reads the API's units
      (`ly`, `log10(X)`, and `S_earth`, defined at 1361 W/m²).
    - **Its typed modules are generated** from `packages/sdk/openapi.json` by
      `scripts/generate.py` (no dependencies). **After the TypeScript SDK's generate, run
      `uv run python scripts/generate.py` in `packages/python-sdk`**;
      `tests/test_generated.py` fails until then. A new operation needs a method in the
      generator's `METHODS` table (or `WEBSITE_ONLY`), or it stops, and a line in the SDK
      guides' method reference (`SDK_GROUPS` in the frontend's `sdk-methods.ts`), whose test
      fails until then.
    - `uv run pytest` and `uv run mypy` (strict, over the package, the generator and the
      tests), on Python 3.11 and 3.13 in CI. Published on PyPI as `arcosmos`, 0.1.0 on
      2026-12-10 (Releases, below). The guides install it from there.
  - `@arcosmos/astronomy` (`packages/astronomy/README.md`): units and quantities, angles as text,
    positions on the sky in Astropy's frames (ICRS, FK5, Galactic, Supergalactic, the
    barycentric mean ecliptic) with their distance, proper motion and radial velocity, and
    `Time` in UTC, TAI, TT, TDB, TCG and TCB, held as Astropy holds a time (two numbers) and
    converted along its paths.
    - `applySpaceMotion` moves a star as Astropy's `apply_space_motion` does (ERFA's
      `pmsafe`), and `moveStar` does the same on plain numbers for many stars.
    - One deliberate difference: a radial velocity that wasn't given stays unknown after a
      move, where Astropy reports pmsafe's artifact of up to about 1 km/s.
    - `frameRotation('icrs', 'galactic')` is the matrix a SkyCoord turns by, for code that
      turns many positions on plain numbers. `roundToUncertainty` and `roundToSignificant`
      are how a computed value is printed.
    - `to()` converts log10 of a unit to the unit and back (`log10(L_sun)` to `L_sun`), and
      mag and dex to a plain number, converting each end of an error, since the map isn't
      linear: a symmetric error becomes an asymmetric one, exactly.
    - `distanceFromParallax` and `distanceModulus` are Astropy's `Distance(parallax=...)` and
      `distmod`, errors to first order; `parallaxDistancePc` and `distanceModulusPc` the same
      on plain numbers (NaN at zero or less).
    - **The habitable zone** (`habitable-zone.ts`, 2026-12-13): Kopparapu et al. 2014's four
      edges (recent Venus, runaway greenhouse, maximum greenhouse, early Mars) as starlight
      for a temperature (`habitableZoneFlux`), as distances for a luminosity too
      (`habitableZone`), and where a planet's starlight puts it (`habitableZonePlace`). The
      runaway greenhouse takes the planet's mass (0.1, 1 or 5 Earth masses). The fits hold for
      2600 to 7200 K; a star outside gets the nearest end's edges and `clamped: true`, so a
      page says so. Plain numbers, no errors yet. The apps, the API and the habitable zone lab
      are to use it, so a drawn ring and a checked answer agree.
  - `@arcosmos/erfa` (`packages/erfa/README.md`): the 90 ERFA functions those need, translated
    line for line, one module each, with ERFA's leap-second table replaceable at run time
    (`setLeapSeconds`). More are translated as the library needs them, with ERFA's own tests
    ported from `t_erfa_c.c`.
- **Astropy's frames, not ERFA's, where they differ:** Galactic is Astropy's (through FK5 J2000
  and its USNO Circular 179 matrix), which is up to about 25 mas from ERFA's Hipparcos-based
  `icrs2g`. Both are kept; the frame is Astropy's, so results match what Python users get.
- **Releases** (decided by the user on 2026-12-05, once the repo was public):
  - **On npm:** `@arcosmos/erfa`, `@arcosmos/astronomy`, `@arcosmos/sdk`, and `arcosmos`.
    `arcosmos` is a package of its own (`packages/arcosmos/`) that re-exports the SDK whole,
    to hold the plain name, as `stripe` and `openai` are their SDKs. Changesets releases it
    with the SDK at the SDK's version (`fixed` in `.changeset/config.json`), and its test
    holds both. The repo's root package is `arcosmos-monorepo`, so the names don't clash.
  - **Each change to a package adds a changeset** (`pnpm changeset`), a change to the Python
    SDK too (below).
  - **Merging the "Version Packages" pull request is a release** (decided by the user on
    2026-12-30: the merge is the only approval). The Release workflow
    (`.github/workflows/release.yml`) runs on every push to master:
    1. While changesets wait, it keeps that pull request open and up to date, with the versions
       and changelogs of `pnpm version-packages` (`scripts/version-packages.mjs`:
       `changeset version`, then the Python SDK's version). Changesets' own action writes it.
    2. A push that changes a package's version releases it (`scripts/release-plan.mjs`), as that
       merge does: both SDKs' checks and tests, then npm, then PyPI.
    - **If a release fails,** run its failed jobs again from the Actions tab. That builds the
      same commit, and skips what is published. Starting the workflow by hand publishes
      whatever npm or PyPI lacks of master's versions.
    - CI doesn't run on that pull request, since `GITHUB_TOKEN` opens it. The release's own
      checks come before anything is published.
    - It needs two settings on GitHub: "Allow GitHub Actions to create and approve pull requests"
      (Actions, General), and no required reviewer on the `pypi` environment.
  - **The workflow publishes with npm's trusted publishing:** no token is stored, and npm adds
    a provenance statement to each version. It runs `scripts/publish-packages.mjs`, which
    publishes each package whose version npm lacks, after the packages it depends on. pnpm
    packs each (writing `workspace:^` as a real range) and npm publishes the tarball: npm
    documents trusted publishing for its own CLI only. `--dry-run` shows what would go.
  - **The first release, 0.1.0, is published by hand,** with `npm login` and the same script:
    npm sets up a trusted publisher only for a package that exists, so 0.1.0 carries no
    provenance. Then each package's trusted publisher is set on npmjs.com (GitHub Actions,
    `Arcvos`, `arcosmos`, `release.yml`), or with
    `npm trust github <package> --file release.yml --repo Arcvos/arcosmos --allow-publish`
    (npm 11.15 or later). Renaming `release.yml` breaks that setting.
  - **What a package ships:** `dist/` and `src/`, so its source maps and "go to definition"
    reach the real code. The packages depend on each other with `workspace:^`, published as
    `^0.1.0`, so an app that installs the SDK and astronomy gets one copy of astronomy.
  - **On PyPI:** the Python SDK, as `arcosmos`, at the npm SDK's version.
    - **The API clients share one version** (decided by the user on 2026-12-11):
      `@arcosmos/sdk` and `arcosmos` on npm, and `arcosmos` on PyPI. A version means the same
      methods in both languages; the methods themselves can't drift, since both are generated
      from the API's OpenAPI document and CI holds the chain (under Built so far).
      - Changesets sets it. A change to the Python SDK alone still adds a changeset, naming
        `@arcosmos/sdk` and saying what changed for Python; that package's changelog covers
        both.
      - `pnpm version-packages` writes it into `packages/python-sdk/pyproject.toml` and
        `uv.lock`. Don't edit either by hand: the client reads the version back for
        `__version__` and its User-Agent.
      - `pnpm check:packages` fails, in CI and before each release, when the four copies
        differ (`scripts/sdk-versions.mjs`, which also runs alone and prints them).
      - Only plain `x.y.z` versions: npm and PyPI write a pre-release differently
        (`0.2.0-beta.1`, `0.2.0b1`), so those wait until one is needed.
      - The cost: a release can carry nothing new for one language.
    - **0.1.0 went out on 2026-12-10,** to TestPyPI then PyPI, through the workflow. PyPI
      keeps an attestation naming `Arcvos/arcosmos`, `release-python.yml` and the `pypi`
      environment. Installed fresh from PyPI, the README's examples ran against production.
    - **A release reaches PyPI through the Release workflow.** Once npm has the version, its
      `python` job starts the Release Python SDK workflow (`release-python.yml`) with the target
      `pypi` and waits for it, so a failure there fails the release. PyPI having the version
      already ends it.
      - That workflow builds the commit npm's packages came from, though master may have moved
        on. It refuses a version the npm SDK doesn't share, and one npm lacks.
        It waits up to 10 minutes for npm to serve a version just published.
      - To rehearse on TestPyPI, run it by hand with `testpypi`, its default. Only a change to
        how the package is built needs that.
      - The `python` job may start it because a `workflow_dispatch` is one of the events
        `GITHUB_TOKEN` can trigger a run with (`actions: write`). PyPI's trusted publisher
        still sees `release-python.yml`.
    - **The workflow** tests, builds and checks the files (`twine check --strict`) in one job,
      and publishes them in another, the only one allowed an OIDC token, through the GitHub
      environment its target names (`pypi`, `testpypi`). It publishes with PyPI's trusted
      publishing and PyPI's own action (`pypa/gh-action-pypi-publish`), which uploads an
      attestation for each file. A version already there is skipped.
    - **PyPI never takes a version twice,** even after it is deleted, nor does npm: a broken
      release is yanked (deprecated on npm) and followed by the next version, on both.
    - **No first release by hand:** unlike npm, PyPI takes a trusted publisher for a project
      that doesn't exist yet (a pending publisher, under Publishing in the account), and the
      first run creates the project. One is set on pypi.org and one on test.pypi.org:
      GitHub, `Arcvos`, `arcosmos`, `release-python.yml`, and the environment `pypi` or
      `testpypi`. Renaming the file or an environment breaks that setting.
    - **Who owns it:** the user's PyPI account, until the organization requested for Arcvos LLC
      (pending on 2026-12-10) is approved and the project moves into it.
    - **The monitor** checks hourly that npm and PyPI give the same latest version, and alerts
      once they have differed for a day (`sdk-versions`, under Operations).
- **The workspace reads the TypeScript source:** a package's `exports` point at `src/`, and
  `publishConfig.exports` at the `dist/` its build makes for npm. The source uses only syntax a
  type stripper can erase (`erasableSyntaxOnly`), so Node runs it as is.
- **Checked against Astropy and pyerfa:** `packages/astronomy/oracle/` (a uv project) writes the
  fixtures the tests compare with: units, quantities, propagated errors and distances
  (`generate.py`), frames, separations and angle text (`generate_coords.py`), times
  (`generate_time.py`), space motion and velocities through frames (`generate_motion.py`), and
  pyerfa's outputs for every translated ERFA function (`generate_erfa.py`, into
  `packages/erfa/test/fixtures/`). Its README gives the commands. Frames agree with Astropy within 0.0004 µas, times within 10 ps
  (most to the last bit), moved positions within 0.001 µas, and text exactly.
- **The rules between them,** checked in CI by `pnpm check:packages` (`scripts/check-packages.mjs`):
  imports point `sdk` → `astronomy` → `erfa`; none reaches into `api/` or `frontend/`; no
  package's source uses Node built-ins, so each runs in a browser or a Worker; and `erfa` and
  `astronomy` use no network. A package's scripts and tests may (the SDK's read `api/src`).
- **The API and the apps use `@arcosmos/astronomy` too** (`workspace:*`, nothing published),
  so a value means the same in each:
  - The API's `quantities.ts` takes its units and factors from it, keeping its own Zod and
    OpenAPI parts. `derived.ts` computes radii with its quantities: the IAU's au, nominal
    solar radius and temperature, and its first-order propagation. The cross-match moves
    SIMBAD's stars with `moveStar`.
  - **A published error is read one way:** `fromMeasurement(m).symmetrized('larger')`, a
    zero counting as none (`sigmaOf` in `derived.ts`, `oneSigma` in the frontend's
    `format.ts`, used by the size comparison). A log luminosity converts with the package,
    each end of its error, so WOH G64's and μ Cep's derived radius errors changed on
    2026-12-04 (± 90.9 to ± 96.0, ± 321.5 to ± 244.1 R☉).
  - The Hipparcos stars' estimated absolute G (`hipparcos-photometry.ts`) is G less
    `distanceModulus` at the star's distance from the Sun (its object's derived distance).
    The apps add `distanceModulusPc` to an absolute magnitude (the H–R diagram, the Milky
    Way map).
  - **Every unit a measurement is written in** is in `MEASUREMENT_UNITS` (`schemas.ts`), which
    the Measurement schema's description lists. `test/unit/units.test.ts` holds every record
    table, the parameter sets and Gaia's measurements to it, and each must parse in the
    package; `test/integration/units.test.ts` does the same for units read from a column
    (the literature and Solar System compilations). Adding `km` (the Solar System's radii)
    came from this, and `yr` and `W` (its orbital periods and the Sun's luminosity).
  - The frontend's galactic frame is the package's (`frameRotation`) in the Milky Way map and
    the constellations' sky, so Astropy's, 25 mas from the Hipparcos
    matrix they had. The Gaia octree builder takes the same rotation from Astropy
    (`icrs_to_galactic` in `gaia_octree.py`), so the field and the map's own stars agree.
    Octrees built before 2026-12-04 used the Hipparcos matrix; their index's `frame` doesn't
    name Astropy's.
    Its positions are written by `formatAngle` (`formatRa`, `formatDec` in `format.ts`), and
    its constants (light years in a parsec, the IAU's radii and solar temperature) are the
    package's.
  - **`pnpm check:packages` fails** where `api/`, `frontend/` or `monitor/` defines such a
    constant, a frame matrix, a rounding rule or a distance modulus (`5 * Math.log10(`) of
    its own (`ASTRONOMY_RULES`), outside tests. Each exception names its file, its rule and
    why (`ASTRONOMY_EXCEPTIONS`).
  - **Not moved:** PostgreSQL's math (absolute G, distances, the cone's haversine, HEALPix)
    can't import the package, and the TypeScript paired with it stays with it: the
    cross-match's haversine and `distanceError` in `nearby.ts` copy the SQL's on purpose.
    Drawing code's flux from a magnitude (`10 ** (-0.4 * m)`) and the apps' colour tables
    are pictures, not values.

**Production** is `https://arcosmos.space` (the frontend), `https://labs.arcosmos.space` (the labs,
from the same Worker: Classroom, below) and `https://api.arcosmos.space` (the API), each a Custom
Domain declared in its package's `wrangler.jsonc` (`routes`). The workers.dev addresses
still answer but aren't official: don't name them in code, docs or examples. The API names the keys
page as `API_KEYS_PAGE` (`api/src/v1/keys.ts`).

The public API so far, under `/api/v1`. The site's reference at `/docs/api` is the full reference,
written from the OpenAPI document; Scalar's, to try requests in, is at `/docs/api/interactive` and
`/api/v1/docs`.

**Objects** (`objects.ts`, `planets.ts`, `hierarchy.ts`, `solutions.ts`, `resolve.ts`, `system.ts`,
`classifications.ts`)

- `GET /objects/{identifier}` resolves a name, designation or object id. It returns the object's
  identifiers, relations and per-source measurements, with units, uncertainties, references and
  catalog releases.
  - A star's measured angular diameters come from JMDC (`jmdc.diameters`, VizieR II/345, the
    2021 copy). A JMDC record is a star (`ID1`) with a row per published measurement, so a
    record table can read every row (`rows: 'all'` in `measurements.ts`). Each diameter
    carries its method and band (`basis`) and the catalog's `note`.
  - **Estimated angular diameters** come from JSDC v2 (`jsdc.stars`, VizieR II/346, 465,877
    Hipparcos and Tycho stars). JSDC computes them from each star's magnitudes and spectral
    type, through surface-brightness relations calibrated on JMDC.
    - They are a quantity of their own, `angular_diameter_limb_darkened_estimated`, so no
      client takes one for a measurement. Their `basis` names the spectral type assumed.
    - Each comes with JSDC's chi-square, `angular_diameter_estimate_chi2`: how far the
      estimates from different pairs of magnitudes disagree.
    - A record is a star, keyed by `Name`: SIMBAD's main identifier for the brightest stars
      (`* alf Ori`), else HD, TYC, BD and so on. Identity sync links it by that name, only
      within 10 arcmin of JSDC's position (`_link_jsdc`).
    - Checked against JMDC on 2026-12-01: the median estimate is within 2.5% of the
      measurement in every luminosity class, supergiants included (22 stars, 86% within
      2 sigma).
    - Identity sync links 463,960 of its 465,877 stars. Of the Hipparcos stars brighter
      than Hp = 6, about 83% then have a radius (469 from a measured diameter, 3,321 from
      an estimate), against about 10% from JMDC alone. Objects with a radius went from
      692 to about 448,600.
  - **The literature compilation** (`literature`, from `ingest/curated/literature.toml`) holds
    values for well-known stars the catalogs miss or can't place, each copied by hand from a
    paper with its bibcode. It covers the famous red supergiants and hypergiants: VY CMa's
    diameter is in a paper JMDC lacks, μ Cep has no usable parallax, and Stephenson 2-18 has
    only a luminosity and a temperature.
    - So far 46 stars: VY CMa, NML Cyg, S Per, UY Sct, KY Cyg, Westerlund 1-26, Stephenson
      2-18, WOH G64, Alnilam, μ Cep, RW Cep, ρ Cas and the Pistol Star (2026-12-01), then
      Betelgeuse and Antares (2026-12-12), whose catalog radii rested on Hipparcos 2007's
      parallax and, for Antares, an 800 nm diameter, then Arcturus (2026-12-14), whose
      temperature no catalog gave: the Gaia FGK benchmark stars' 4,286 ± 35 K (Heiter et al.
      2015, Table 10). Its spectral type read as 4,487 K, too hot for a metal-poor giant.
      Then R Lep (2026-12-15), R Scl, Y CVn, KW Sgr, AH Sco, VX Sgr and HR 5171 A
      (2026-12-17), four white dwarfs (2026-12-18), Aldebaran (2026-12-28), and Alpha Centauri
      A and B, Capella and Algol, Cruzalèbes et al. 2013's 13 stars and β Sge (2026-12-29),
      all below.
      Research agents read each value in the paper itself (ar5iv, arXiv), quoting it; values
      they couldn't confirm, or converted themselves, were left out.
    - **R Lep** (Hind's Crimson Star, 2026-12-15, the user's call: a carbon Mira unusual
      enough to warrant it):
      - **Diameter and temperature:** van Belle et al. 1997's K-band Rosseland diameter,
        12.00 ± 1.92 mas, and the temperature from it and the bolometric flux,
        2,058 ± 181 K. Gaia DR4's model gave 3,771 K, from oxygen-rich atmospheres.
      - **Distance:** Andriantsaralaza et al. 2022's 471 +88/−64 pc, Gaia DR3's parallax
        corrected for bright AGB stars (RUWE 2.55).
      - **Radius:** the API derives about 610 ± 150 R☉ from them. Before, it had only Gaia
        DR4's model radii, 194 and 218 R☉ (FLAME, GSP-Phot), since JMDC gave it no
        limb-darkened diameter.
      - It resolves as "Hind's Crimson Star", an alias in the curated names.
      - JMDC lists its K-band uniform disk under the wrong paper.
      - A carbon star's K band may take in molecular layers above the photosphere: Rau et
        al. 2017's dynamic model puts the photosphere at 7.64 mas (a model's, with no
        error), which the entry's comment records.
    - **From a literature scan of about 48 large stars (2026-12-17, the user's choice of
      seven):** each had a better measured diameter or distance than the one the API used.
      Shown radius before and after, in R☉:
      - **R Scl, 425 to 345.** JMDC's most precise diameter, Cruzalèbes et al. 2013's, has
        an error of 0.005 mas where the paper gives 0.05, so it won by precision. Now
        Wittkowski et al. 2017's Rosseland 8.9 ± 0.3 mas at Maercker et al. 2018's
        phase-lag distance, 361 ± 44 pc. JMDC miscopies other Cruzalèbes errors too (TX
        Psc's 0.36 mas as 0.0036).
      - **Y CVn (La Superba), 396 to 318:** JMDC's diameter at Andriantsaralaza et al.
        2022's period-luminosity distance, 249 pc. They set Gaia DR3's parallax aside, and
        DR4's agrees with the 249.
      - **KW Sgr, 1012 to 965,** and **AH Sco, none to 1109:** Arroyo-Torres et al. 2013's
        Rosseland diameters (UY Sct's paper) at DR3's parallax. KW Sgr's came from JSDC's
        estimate before. AH Sco's DR4 parallax disagrees with DR3's by about 3 sigma.
      - **VX Sgr, none to 1482:** Chiavassa et al. 2010's diameter at Xu et al. 2018's maser
        parallax. Jadlovský et al. 2026's GRAVITY radii are listed after it (1556 in its
        active cycle, 1456 in its quiet one).
      - **HR 5171 A, none to 1302:** Wittkowski et al. 2017b's diameter at Kasikov et al.
        2026's distance from its co-moving stars, 2953 pc (DR3's own parallax is under 5
        sigma). It goes by the display name HR 5171 A, else HD 119796.
      - **KY Cyg, 1420 to 883:** Healy et al. 2024's published radius, and 905 derived from
        its luminosity and temperature, where Chun et al. 2020's pair gave 1032. The entry's
        comment says why Healy leads: Mauron & Josselin 2011's luminosity, summed over the
        whole spectrum, agrees with Healy's within 0.01 dex at the same distance. Healy's
        catalog gives no error on log L, so the entry uses its bolometric magnitude's error
        over 2.5, as its note says.
      - **None of these use Gaia DR4's parallaxes.** Whether DR4 may replace Hipparcos or
        DR3 for bright stars waits for the user: papers are to decide star by star.
      - The sources page's star list (`components/sources/literature-stars.ts`) and
        `/largest-stars` (VX Sgr, HR 5171 A and AH Sco) follow. Production needs
        `pnpm ingest:prod literature`, then `identity`.
    - **Four white dwarfs** (2026-12-18, the user's call), which the catalogs give no right size:
      Gaia DR4's models have none (Object lookup, below). Each has a published radius and the
      temperature it rests on, read in the papers:

      | Star | Radius, R☉ | Temperature, K | From |
      | --- | --- | --- | --- |
      | Sirius B | 0.00802 ± 0.00011 | 25,922 ± 296 | Joyce et al. 2018 |
      | 40 Eri B | 0.01308 ± 0.00020 | 17,200 ± 110 | Bond, Bergeron & Bédard 2017 |
      | Procyon B | 0.01234 ± 0.00032 | 7,740 ± 50 | Provencal et al. 2002 |
      | Stein 2051 B | 0.0114 ± 0.0004 | 7,122 ± 181 | Sahu et al. 2017 |

      - Nobody has measured a white dwarf's angular diameter. These come from the star's
        spectrum or colors, its flux and its parallax, not from a mass-radius relation.
      - Bond et al. 2017's 0.008098 ± 0.000046 for Sirius B, the value usually quoted, is listed
        second: its error is the fit's internal one, and Joyce et al. publish the same analysis
        in full.
      - Procyon B leads with the 2002 measurement. Bond et al. 2015 move it to a smaller
        parallax, which should make the radius larger, and theirs is smaller (0.01232).
      - 40 Eri B goes by HD 26976: SIMBAD's `* omi02 Eri b`, a planet candidate at 40 Eri A,
        normalizes like `* omi02 Eri B`.
    - **Aldebaran** (2026-12-28, the user's call, after the lab review): Richichi &
      Roccatagliata 2005's 20.58 ± 0.03 mas, the width the Gaia FGK benchmark stars adopt
      (Heiter et al. 2015, Table 4), where its radius came from JMDC's newest, Mozurkewich et
      al. 2003's 21.10 ± 0.21 mas at 800 nm. JMDC's copy has nothing on it after 2003.
      - It combines lunar occultations (2.2 and 3.6 µm) and VLTI interferometry (K band),
        whose uniform disks agree: 19.95 ± 0.03 and 19.98 ± 0.05 mas. The limb-darkened
        width is from their mean by a model ratio.
      - So the star size lab's chart of the two methods leaves it out (`widthsByMethod`
        counts a width whose basis names both for neither), and its light curve stays the
        1984 occultation's. The Moon activity's keys give the 2005 values.
      - Its radius goes from about 46.4 to 45.2 R☉, at SIMBAD's parallax. The paper's own,
        44.2 ± 0.9 R☉, is at Hipparcos 1997's 19.96 pc.
      - Production needs `pnpm ingest:prod literature`, then `identity`. Then the size
        comparisons' pictures of Aldebaran (`arcturus-vs-aldebaran`,
        `aldebaran-vs-betelgeuse`, `sun-vs-aldebaran`) hide until they are drawn again from
        a site with production's data (`build-share-images.mjs --pairs …`).
    - **Cruzalèbes et al. 2013's stars** (2026-12-29, the user's call): 13 whose widths JMDC gives
      with errors 10 to 100 times too small, so the API skips its rows (`MISCOPIED_ERRORS`,
      below). Each has the paper's own width, error and radius: Canopus, Atria, Alphard, ζ Ara,
      Yed Prior, γ Hyi, ο¹ Ori, Brachium, γ Ret, 119 Tau, W Ori, T Cet and TW Oph. The
      other three are R Scl, which the compilation has, and TX Psc and Diphda, which have
      other widths in JMDC.
      - **Canopus leads with Domiciano de Souza et al. 2021's** 7.184 ± 0.029 mas, by the fifth
        rule: four times as precise as 6.92 ± 0.11, by the same method. The two differ by 2.3
        sigma. Its radius goes from 70.5 to 73.2 R☉. The others' values barely move, and their
        errors grow.
      - Production needs `pnpm ingest:prod literature`, then `identity`, before the API's
        deploy, or T Cet and TW Oph have no derived radius in between. Then the picture of
        `sun-vs-canopus` is to be drawn again.
    - **Alpha Centauri, Capella and Algol** (2026-12-29, ARC-46):
      - **Alpha Centauri A and B:** Kervella et al. 2017's widths at Akeson et al. 2021's
        orbital parallax, 750.81 ± 0.38 mas, where SIMBAD gives each star Hipparcos 1997's.
        Radii 1.217 and 0.859 R☉ (were 1.233 and 0.875), at 1.3319 pc.
      - **Capella** is one object in SIMBAD, two giants in fact. Its values are the larger's,
        Aa's: Torres et al. 2009's width at Torres et al. 2015's orbital parallax, 11.98 ± 0.57
        R☉ (was 13.5). It goes by HD 34029, since `* alf Aur` is also an empty record's.
      - **Algol**'s radius is Algol A's, Baron et al. 2012's 2.73 ± 0.20 R☉ (was 3.7, JSDC's
        estimate from three stars' light). Its width was fitted as a uniform disk, so none is
        computed.
      - Production needs `pnpm ingest:prod literature`, then `identity`. Then the pictures of
        `sun-vs-capella`, `sun-vs-rigil-kentaurus` and `toliman-vs-sun` hide until drawn again.
    - **β Sge** (2026-12-29, the user's call): van Belle et al. 2009's 1.765 ± 0.012 mas
      (Table 7). JMDC lists the paper's uniform disk with a ratio beside it, so its only
      usable width was Hutter et al. 1989's, 2.5 times as wide (`DOUBTED_DIAMETERS`, below).
    - μ Cep deliberately has no distance: Cep OB2 membership is disputed and the other
      distances come from comparing it with Betelgeuse, so it shows its first published
      radius (Montargès et al. 2019, 972 ± 228 R☉) instead of one derived from a guess.
    - **Betelgeuse and Antares, by the Precedence rules (2026-12-12):**
      - Betelgeuse's radius is now about 788 ± 54 R☉, where it was 694 ± 88: Ohnaka et al.
        2011's K-band continuum diameter at MacLeod et al. 2025's parallax, 5.8 ± 0.4 mas
        (Hipparcos and radio positions fitted with its companion). Harper et al. 2017's
        4.51 ± 0.80 mas follows it, and would give about 1010 R☉.
      - Antares keeps Hipparcos 2007's parallax, which the catalogs give. Gaia has none, and
        the Upper Sco subgroups named after it placed it by sky position and disagree (139 to
        158 pc), so no distance is listed. Its K-band continuum diameter (Ohnaka et al. 2013)
        replaces JMDC's 800 nm one: about 682 ± 116 R☉, where it was 726 ± 123.
      - Antares is now the smaller of the two, so the size comparison's canonical pair is
        `antares-vs-betelgeuse` (`NOTABLE_PAIRS`).
    - The file is the catalog's source, reviewed like code. Its header gives the rules:
      - copy values exactly, with their errors;
      - prefer inputs (diameter, distance) to conclusions, and add the paper's own radius;
      - prefer near-infrared continuum or Rosseland diameters for red supergiants;
      - note the distance a luminosity or radius assumed.
    - **Where papers disagree, the order of a star's values is the decision** (the header's
      Precedence, written 2026-12-12 on the user's request). The API and the apps take the
      first usable value of each kind, never the most precise: the diameter, the distance
      (a parallax or a distance), the luminosity and temperature (a pair from one paper,
      placed by its luminosity) and the published radius. The curator lists each kind best
      first, by six rules in turn:
      1. not superseded (a better later measurement, the authors' revision, a paper showing
         it wrong);
      2. the more direct method (a parallax or a cluster's member parallaxes before a
         kinematic or comparative distance; never a distance from the star's own model);
      3. published before preprint;
      4. at the star's listed distance;
      5. the more precise;
      6. the newer.

      A new paper leads only where the rules put it first, and a star's comment says which
      value leads and why where the rules leave it unclear. So Stephenson 2-18 keeps Fok et
      al. 2012's pair (2150 R☉, no error) while Siebert et al.'s preprint (about 1840 R☉)
      waits for publication. Before the rules, the code took the compilation's most precise
      value, and an equal tie the first listed.
    - `pnpm ingest literature` checks every value (`sources/literature.py`: known quantity
      and unit, positive errors, a well-formed bibcode, and rule 3: a star's preprint comes
      after every published value of its kind) and loads `literature.entries`, one
      row per value naming its own quantity and unit. A release is the date and the file's
      checksum, so an unchanged file is skipped.
    - Identity sync links each star by its `name`, a SIMBAD identifier, as JMDC's are
      (`_link_literature`). The name must be unique once normalized: `* mu. Cep`
      normalizes like the variable MU Cep, so μ Cep goes by HD 206936. A star that links to
      nothing is logged as a warning.
    - **Its stars' names are in the curated names** (`names.toml`, under The curated names,
      below): Westerlund 1-26, Stephenson 2-18, WOH G64, the Garnet Star and HR 5171 A as
      display names, and "St2-18", "Wd1-26" and "Hind's Crimson Star" as aliases. Until
      2026-12-17 the compilation held them (`display_name`, `aliases`), with 18 nearby
      stars' names alone. A star in it now needs values.
    - Its record table reads the quantity and unit from columns (`quantity: { column }` in
      `measurements.ts`) and an error as `either` symmetric or two positive sides.
  - **The Sun's planets** come from the Solar System compilation (`solar-system`, from
    `ingest/curated/solar_system.toml`), written as the literature compilation is and checked
    by the same code (`sources/curated.py`). No other catalog lists them: SIMBAD leaves out
    the Solar System.
    - Each planet's mean `radius`, `equatorial_radius` and `polar_radius`, in km, from
      the IAU working group's report (Archinal et al. 2018, Table 4; its 2019 correction
      doesn't touch the table). The giants' are at the one-bar level, and Earth's are "for
      comparison only" (the IAU's nominal 6378.1 and 6356.8 km round them). Each value's
      `note` carries what the report says of it.
    - **Its orbit** (2026-12-13, for the habitable zone lab): `semi_major_axis` (AU) and
      `eccentricity` (no unit) at J2000 from JPL's approximate Keplerian elements (Table 1,
      the fit for 1800 to 2050 AD), each note giving the page's rate per century; Earth's are
      the Earth-Moon barycenter's, as the table gives them. `orbital_period` (yr) is JPL's
      sidereal period from its planetary physical parameters.
    - **JPL's pages have no bibcode**, so those values name their source by `reference` and
      `url` instead (`links` in `parse_value`, only for this file), which the API gives as
      the reference's label and address (`link` on a record table's bibcode reference). JPL's
      numbers are a later fit than the 1992 Explanatory Supplement's table, so that book's
      bibcode would be wrong for them.
    - **The Sun's own entry** holds IAU 2015 Resolution B3's nominal `luminosity`
      (3.828e26 W) and `effective_temperature` (5772 K), noted as exact conversion factors,
      not measurements. A body with no `orbits` (only a star may have none) isn't made an
      object: identity sync links its record to the one object another catalog names so,
      CNS5's Sun (match method `catalog_name`), which keeps its own name and type.
    - Identity sync gives each other body an object of its own, typed and named as the file
      says, orbiting the body its `orbits` names (`_sync_solar_system`). The SIMBAD link
      step leaves these objects out, so a SIMBAD namesake never joins one.
    - `GET /objects/Sun/planets` and `/system` list them, each relation naming its catalog.
      `planet_count` and `has_planets` stay the archive's, as documented: 0 for the Sun.
    - The system viewer draws their orbits from these values (`diagramPlanet` in its
      `orbits.ts` takes the archive's value first, else the first listed). Moons and dwarf
      planets would be more bodies of the file (a new `type`).
    - Production needs `pnpm ingest:prod solar-system`, then `identity`, before the API's
      deploy: the API reads the entries' new `reference` and `url` columns.
  - `derived` holds values the API computes from those measurements, each with its `method`
    and its `inputs` (the measurements used, as listed). So far a star's radius and an
    object's distance from the Sun (`derived.ts`, rules in the `derived` field's
    description). The radius, at most one, by the first method that has its inputs:
    1. `angular_diameter_and_parallax`, from a measured diameter and a parallax:
       - the diameter is the most precise limb-darkened one with an error;
       - it must lie within 1 to 1.2 times its row's uniform disk, which catches about 70
         JMDC rows that hold the LD/UD ratio instead;
       - it can't be one JMDC notes as revised later;
       - it can't be one a paper adopted rather than measured (`ADOPTED_DIAMETERS`: the Keck
         nuller survey's, Mennesson et al. 2014, which was the best diameter of 16 stars, Algol
         and Fomalhaut among them), nor one JMDC lists under the wrong star
         (`MISFILED_DIAMETERS`: υ Cet's under ν Cet, υ And's under ν And,
         and 56 Gem's under κ Aqr);
       - nor one of Cruzalèbes et al. 2013's (`MISCOPIED_ERRORS`, 2026-12-29, ARC-48): JMDC
         copied its 16 errors 10 to 100 times too small (Canopus's 6.92(11) mas as ± 0.0011),
         so each won by false precision. JMDC's rows are listed unchanged. Thirteen of the 16
         count with the paper's own errors, from the literature compilation (above);
       - nor β Sge's and λ Her's of Hutter et al. 1989 (`DOUBTED_DIAMETERS`, 2026-12-29): the
         paper says its widths of stars under 5 mas come out up to twice too large. β Sge's is
         2.5 times a later one's, λ Her's 1.6 times JSDC's estimate. A width is skipped so
         only on its own paper's word, one star at a time;
       - the literature compilation's diameter comes before any catalog's, even a more
         precise one: its curator chose it (μ Cep's K-band diameter over JMDC's 800 nm one).
         Of its own, the first usable one it lists (`preferLiterature`);
       - the parallax is SIMBAD's, else the most precise, at 5 sigma or better.
    2. `angular_diameter_and_distance`: the same at a distance the compilation gives
       (cluster, association, averaged parallaxes). The compilation lists a distance only
       where the radius should be computed at it, so its usable parallaxes (masers) and
       distances with an error come before the catalogs' parallaxes, the first it lists
       first (`radiusDistance`). VY CMa's averaged 1.17 kpc is listed before its two maser
       parallaxes. An asymmetric error counts as its larger side.
    3. `estimated_angular_diameter_and_parallax` and `..._and_distance`: the same from
       JSDC's estimate, when no measured diameter qualifies **and no radius is published**
       (`hasPublishedRadius`, the user's decision of 2026-12-29). An estimate with a
       chi-square above 5 is skipped, as JSDC flags those itself. A measured diameter always
       wins, however precise the estimate.
       - A published radius is a `radius` in R☉ that isn't a limit, with or without an error:
         the compilation's or an archive host's, never a model's `radius_estimated`. The site's
         `starRadius` ranks by the same test.
       - No radius is derived then, since the published one is among the measurements. 839
         archive hosts lost theirs, and the site showed the published one already.
       - It doesn't come before a luminosity and a temperature's (4), nor a measured diameter's.
    4. `luminosity_and_temperature`: by the Stefan-Boltzmann law against the nominal Sun
       (5772 K), from a luminosity (or log luminosity) and a temperature that one paper in
       the compilation gives together: the first luminosity listed whose paper also gives a
       temperature, whatever their errors. Null uncertainty when the paper gives no errors. A log luminosity converts with each end of
       its error, and the larger side counts. Only from the compilation: the Exoplanet
       Archive's composite values mix papers, and its hosts publish radii anyway.
  - **An object's distance from the Sun** (`distance` in `derived`, `distanceFromSun` in
    `derived.ts`, 2026-12-17, on the user's request that the Milky Way map place
    Betelgeuse where its page does), at most one:
    1. the distance the derived radius was computed at, when it came from an angular
       diameter;
    2. else `radiusDistance`'s choice: the literature compilation's first usable parallax or
       distance, then SIMBAD's parallax at 5 sigma or better, then the most precise such
       parallax (Gaia DR4's included);
    3. else the first distance published (pc, kpc or ly), whatever its error.

    Its method is `parallax` (1000 / parallax, the error to first order) or
    `published_distance` (converted to pc, an asymmetric error as its larger side), with the
    one measurement used as its input. None where only a parallax under 5 sigma is known.
    - **The apps read it rather than a rule of their own,** so every app places an object
      alike: the lookup's summary (`distanceMeasurementOf`), the size comparison's article,
      the scale lab's gulf, and through `GET /stars/bright` the Milky Way map, the
      H–R diagram and `/brightest-stars`. The key facts still show the published parallax
      (`factFor` takes only a derived radius).
    - ESA's unreliable-astrometry flag and DR4's zero-point aren't applied, as for the
      radius: Aludra (Hipparcos 1.64 ± 0.40 mas) is placed by Gaia DR4's 1.556 ± 0.211.
- **Any Gaia DR3 source is an object, without a stored row** (`gaia-objects.ts`,
  `gaia-sources.ts`). About 14.5 million Gaia DR3 ids reach a stored object through SIMBAD;
  the other 1.8 billion sources are read from the Gaia tiles on R2 when asked for.
  - **When.** An identifier nothing stored answers to, if it is `Gaia DR3 <source id>`, is
    looked up in the tiles (`gaiaOutcome` in `objects.ts`). PostgreSQL always goes first.
  - **Its id is computed, not stored**: a version-8 UUID holding the source id,
    `67616961-0003-8…` ('gaia', DR3). `gaiaObjectId` makes it and `gaiaSourceOfObjectId`
    reads it back, so the id works in every route and link with no row behind it. Stored
    objects are all version 4, so the two never collide. A row per lookup would grow without
    bound: nothing stops a client walking through ids. DR4 gets its own marker.
  - **If the source is later matched** to a stored object, the computed id resolves to that
    object, as a merged object's id does (`merged_from`).
  - **What it has:** its designation, Gaia's position with the error ellipse of `ra_error`,
    `dec_error` and their correlation, and Gaia's parallax, proper motion, radial velocity,
    G, BP, RP and RUWE. No type, no other identifiers, no relations.
    - Gaia's single-precision columns are float32. They're written with the fewest digits
      that give the same float32 back (`published`): 8.984749, not 8.984748840332031.
    - The magnitudes carry no uncertainty: Gaia publishes a flux over its error, not a
      magnitude error. The record has those columns.
  - **Every object route takes one.** Planets, members, parents, solutions and
    classifications are empty lists. The cone is drawn on its Gaia position. Nearby search
    and distance find its row in `nearby.stars` by Gaia source id, which GCNS rows carry.
  - **The request's lookup lives in an AsyncLocalStorage** (`withGaia` in `index.ts`, `gaia()`
    where needed), since the resolving and loading functions take only a database client.
  - **The reader** (`src/gaia/catalog.ts`) reads a tile's footer (cached per isolate).
    - `locate` then reads only the ids of the row group the source id points to (about
      0.12 MB). That says where the source is, or that Gaia DR3 lacks it.
    - `rowAt` reads that row group (about 3 MB, 150 to 290 ms of CPU) for the row.
    - Measured on `v2`: 0.48% of sources sit outside the pixel their id encodes, and the
      search around it found all of a sample.
  - **Existence is enough for most routes.** `gaia().exists` serves resolution and
    `objectSummary`, so a route that only needs to know the source exists never reads its
    row. That covers parents, members, classifications, planets and solutions, which are
    empty for a Gaia-only object. `gaia().dr3` reads the row, for the object, its
    measurements, a cone's center and the catalog record.
  - **An isolate keeps what it read** (`gaia-sources.ts`): up to 4,096 locations and 512
    rows, the least recently used going first. A build never changes, so nothing goes stale.
    Concurrent requests share a read, and a failed read is a 503 that isn't kept. So is a
    build that can't be opened: only one that isn't there counts as missing
    (`NoGaiaBuildError`), and an answer reached without it isn't kept either.
    - The lookup page asks for the object, then its parents, members and classifications.
      Each of those used to re-read the row group. Measured in production on 2026-12-01:
      0.9 to 1.3 s each, so 2 to 4 s for the page.
    - Through the dev server against the real bucket on 2026-12-02: the object 0.26 to
      0.36 s, a follow-up 0.07 s once the source is kept, and 0.18 s where only its ids are
      read.
  - **The build read is `GAIA_DR3_BUILD`** (`v2`) in `gaia-sources.ts`. The catalog itself is
    registered in PostgreSQL by `pnpm ingest gaia-release --build v2` (name, citation, the 32
    columns' documentation; no rows), which `metadata.catalogs` and `GET /catalogs/gaia-dr3`
    read. Without a build in the bucket, a Gaia-only source is simply not found.
  - **In a deployed Worker** (`wrangler tail`, 2026-12-01), a lookup of a Gaia-only source
    took 0.5 to 1 s and 150 to 290 ms of CPU, against 0.35 s and 26 ms for a stored object.
    The row group's read and decoding are most of it.
- **Gaia DR4** ([GAIA_DR4.md](GAIA_DR4.md); `gaia-objects.ts`, `gaia-sources.ts`, `objects.ts`).
  DR4 numbered its sources afresh, so it is its own catalog, `gaia-dr4`, with its own
  computed ids (`67616961-0004-8…`, `gaiaDr4ObjectId`) and namespace `gaia_dr4`.
  - **`Gaia DR4 <id>` resolves** for any of `gaia_source`'s 2.0 billion sources
    (`gaiaDr4Outcome`). The DR4 row's `dr3_source_id` (DR4's own cross-match) leads to the
    stored object of its DR3 counterpart when there is one (`matched_by: dr3_neighbourhood`);
    otherwise the source is an object of its own.
  - **A shared number, confirmed by position** (`same_source_id_and_position`, 2026-12-13,
    on the user's request): ESA's cross-match leaves out many sources with a non-single-star
    solution. Such a DR4 source (no `dr3_source_id`) is the DR3 source of its own number
    when:
    - the links don't give that DR3 source to a renumbered DR4 source;
    - moved to J2017.5 by `moveStar`, it lies within 1" of DR4's position;
    - their G magnitudes are within 1.

    `sameSourceByPosition` in `gaia-objects.ts` holds the rule, `gaia().sameNumberDr3`
    reads the tiles for it, and `dr3Of` and `dr4Of` use it both ways. Resolutions and
    identifiers then name that method. On the exoplanet candidates' hosts, every such pair
    lay within 20 mas (GAIA_DR4.md, Identity).
    - **What it reads:** resolving a DR4 designation checks the rule only when a stored
      object answers to the DR3 number. A DR4 object's own load (its DR3 identifier, the
      nearby table's row) checks it whenever ESA gives no counterpart. That costs one DR3
      read of about 0.3 MB, in parallel with the links'.
  - **A DR4 object is typed from Gaia's classification** (`gaiaDr4Type`, decided by the user
    on 2026-12-04):
    - `star` when DSC-Combmod's star probability is above 0.5 (`CLASS_PROBABILITY_MIN`),
      as DR3's `classlabel_dsc` took a class;
    - `galaxy` when the quasar or galaxy probability is above 0.5 and ESA's candidate table
      for that class lists it too (a quasar is filed as SIMBAD files `QSO`, under `G`);
    - else untyped, as a source with no probabilities is. DR3-only objects stay untyped: the
      DR3 subset has no probabilities.

    `object_type_source` and `/classifications`' `current_types` then name `gaia-dr4`. A
    route that only needs the summary reads the five class columns alone (`gaia().dr4Class`,
    `columnsAt` in `catalog.ts`, about 0.25 MB), unless the row was read already. The
    lookup then draws a portrait, colored by the model temperature (below).
  - **DR4 is the default for Gaia-only stars.** A DR3 designation or computed id that no stored
    object answers to resolves to the DR4 source it probably is (`gaia().dr4Of`), the DR3 id
    as `merged_from`. Where DR4 has none, it stays a DR3 object.
    - The DR4 source is found by the same number when that DR4 row's `dr3_source_id` names
      the DR3 source (96.9% of probable matches).
    - Else it is found in the links build (`catalogs/gaia/dr4-links/v1`, `pnpm ingest
      gaia-dr4-links`): the 54,649,882 DR3 sources DR4 renumbered, by DR3 id. The answer is
      checked the same way.
    - Else by the same number confirmed by position (above).
    - 17,389 DR3 sources split ambiguously between renumbered DR4 sources stay DR3.
    - With no DR4 build in the bucket (as in the DR3-only test fixture), nothing changes.
  - **A stored object whose `gaia_dr3` identifier has a DR4 counterpart** lists its DR4
    designation, record and measurements beside DR3's, at most two (`dr4OfStored`). This adds
    a DR4 read to such lookups.
  - **What a DR4 object or record holds:** the core row and its companion's, read at the same
    location (`gaia().dr4`). Its measurements are built by `gaiaDr4Measurements`:
    - `basis` names the module each value came from (the `*_origin` columns);
    - notes carry ESA's unreliable-astrometry and unreliable-photometry flags;
    - `parallax_zero_point` is ESA's tentative zero-point, to subtract before computing a
      distance;
    - the astrophysical parameters are model estimates under `_estimated` quantities
      (`radius_estimated`, never `radius`), with the 16th and 84th percentiles as
      `percentiles` uncertainties;
    - ESA's preferred value (`teff`, `logg`, `mh`, `ag`, `ebpminrp`) is a copy of one
      module's, and `ap_origin` names only the table it came from (`ap_xp` holds GSP-Phot and
      ESP-UCD alike). So the module whose value equals ESA's is noted as preferred, and
      ESA's appears on its own, without an uncertainty, only where no module's here equals
      it. Proxima Centauri's preferred temperature is ESP-UCD's, with no preferred gravity
      or metallicity;
    - the class probabilities, plus `classification` for membership of the quasar and galaxy
      candidate tables.
  - **In the apps** (`format.ts`): the Measurements tab lists the `_estimated` quantities in
    a group of their own, "Model estimates", headed by what they are and what they lack
    (`GROUP_NOTES`). Each row shows its pipeline (`basis`) and ESA's note. The class
    probabilities and the parallax zero-point have labels and hints of their own, and
    `classification` is labelled "Type", since it is no longer only SIMBAD's.
  - **`GET /catalogs/gaia-dr4/records/{id}`** gives all 98 columns, core first. The reader's
    `Row` carries booleans as booleans.
  - **The builds read** are `GAIA_DR4_BUILD` and `GAIA_DR4_LINKS_BUILD` (`v1`, `v1`) in
    `gaia-sources.ts`.
  - **Registration:** `pnpm ingest gaia-release --release dr4 --build v1 --links v1` records the
    catalog: its license (CC BY-NC 3.0 IGO, for DR3 too), its citation (the mission paper and
    the DR4 release paper), and the columns of both tables (`gaia_source` and
    `astrophysical_parameters`).
  - **Measured through `wrangler dev` against the real bucket (2026-12-02),** reads proxied
    from the desktop:
    - a DR4-only source 1.9 s cold;
    - a renumbered DR3 source through the links 5.6 s cold;
    - Proxima Centauri with its DR4 values 0.5 s, TRAPPIST-1 2.5 s cold;
    - follow-ups about 0.1 s once read.

    Not yet measured in a deployed Worker.
  - **Tests:** `test/fixtures/gaia-dr4-build.ts` holds real rows of v1 around Proxima, the
    unnamed GCNS star, a renumbered source and Stein 2051 B (`SAME_NUMBER`), with DR3 v2's
    rows around Stein 2051 B's DR3 source. `gaia-dr4-build.py` generates it.
    `fixtureBucket({ dr4: true })` serves it beside DR3's, adding that DR3 tile to the DR3
    fixture's.
    - The response cache is shared, so the DR4 suite asks for URLs of its own (other
      spellings of the same identifiers).
- **An object's canonical name** is its best identifier by `CANONICAL_NAME_ORDER`
  (`_set_canonical_names` in `identity.py`, which defines each kind): a display name, then
  proper names, then designations.
  - **SIMBAD's designations that serve as names beat ours** (2026-12-12, on the user's
    report that Wolf 359 was "GJ 406"): Bayer and Flamsteed, Wolf, Ross, then GCVS letter
    names (`SIMBAD_NAME_DESIGNATIONS`), any of the object's identifiers, not only the
    main one (Ross 154's is `CD-23 14742`). So Wolf 359, Ross 154, AD Leo, EV Lac, UV Cet,
    61 Cyg A and AB Dor are no longer GJ, CNS5 or HIP numbers. A GCVS name that is only a
    number (`V1285 Aql`) ranks after HIP, so GJ 735 stays.
  - They compete only for objects our own catalogs name or designate (CNS5, the archive,
    the compilations). An object only SIMBAD knows keeps SIMBAD's main identifier.
  - A designation written as another SIMBAD object's is written doesn't count: GJ 9332 A is
    `* Y Vel`, and `V* Y Vel` is a Mira. Case counts there, so the brown dwarf `eps Ind B`
    isn't the planet `eps Ind b`.
  - An archive host name that is a designation still ranks above them ("GJ 887" for
    Lacaille 9352, "GJ 411" for Lalande 21185): the curated names' display names fix those.
  - The local sync on 2026-12-12 renamed 663 objects, all of them ones our catalogs name,
    and linked all 18 of the then compilation's names-only stars.
- **The curated names** (`names`, from `ingest/curated/names.toml`, 2026-12-17, on the
  user's request for names that don't compete with SIMBAD's): the names people know objects
  by, where SIMBAD lacks them or canonical naming would pass them over, settled by hand
  instead of by another ranking rule. The file's header gives the rules.
  - **An entry** names its object by `name`, an identifier the object already has (SIMBAD's
    or another of our catalogs') that names no other object once normalized: the Crab
    Nebula goes by NGC 1952, since a star in a cluster's catalog is also "M 1". It gives a
    `display_name`, `aliases`, or both. It may also set the object's `object_type`: Sgr A*
    is a `black_hole` by hand, since SIMBAD's main type for it, `X`, is an X-ray source, as
    for 158,000 objects of every kind.
  - **A display name is the object's canonical name** (namespace `display_name`, first in
    `CANONICAL_NAME_ORDER`, method `curated_display_name`), and resolves. Where another
    object has the same name, resolution puts the object it is curated for first (`standing`,
    under Names resolve, below): "WR 104" is also TW CrB's identifier, "R136" NSV 308's ("R 136"),
    "Sculptor Galaxy" the Sculptor dwarf's ("Scl Galaxy"), "M 25" a variable star's.
  - **An alias resolves to it without renaming it** (namespace `popular_name`, ranked last,
    method `curated_alias`): "Tabby's Star", "Hind's Crimson Star", "Groombridge 34". It too
    takes a name another object has (0029): "30 Doradus" is the Tarantula Nebula, where
    SIMBAD gives "30 Dor" to R136, the cluster inside it.
  - **What it holds:**
    - the literature compilation's stars' names (above);
    - nearby stars' (below);
    - X-ray binaries, which SIMBAD writes "X Cyg X-1" (Cygnus X-1, Scorpius X-1, Hercules X-1,
      Vela X-1, Centaurus X-3, Cygnus X-3);
    - the Gaia black holes, pulsars, supernovae and their remnants;
    - nebulae, clusters and galaxies by their common names, where canonical naming took a
      lesser one of SIMBAD's (Star Queen for the Eagle Nebula, Evil Eye for the Black Eye
      Galaxy, Andromeda for the Andromeda Galaxy), and open clusters by their Messier number
      (M 25 for IC 4725);
    - stars renamed from designations (Kepler-90 for KOI-351, R136a1, WR 104), and Albireo,
      which SIMBAD misspells "Albereo";
    - six stars by their IAU names (below), and Kepler-90's planets b to h, which the archive
      lists as KOI-351 b to h beside "Kepler-90 i";
    - "40 Eridani A", "Beta Cygni", "Albireo A", "Epsilon Lyrae" and "Zeta Reticuli", which
      SIMBAD has under other designations. The last two are pairs it has no object for, so
      each is its brighter half by Hipparcos: eps02 Lyr and zet02 Ret.
  - **Not in it:**
    - designations written out ("UY Scuti" is completed, but the object is still shown as
      `UY Sct`; whether pages show them written out is undecided);
    - names SIMBAD already gives the object;
    - objects SIMBAD lacks (the Pillars of Creation, the Double Cluster as one object,
      Kemble's Cascade).

    SIMBAD's `HIDDEN NAME` identifiers stay unresolvable: some are wrong ("TrES-3b" is on
    the star TrES-3), and the good ones are in the file.
  - `pnpm ingest names` checks the file (`sources/names.py`: no name twice, nor one object
    twice) and loads `names.entries`, a row per name. Identity sync links each entry by
    `name` as it links the literature compilation's stars (`_name_links`, `_link_names`).
    It logs an entry that links to no single object and an alias that already resolves to
    its object; a name another object has is in the run's stats (`shared`).
  - **The local sync on 2026-12-17** renamed 77 objects (KOI-351 to Kepler-90, M 87* to
    M 87, CNS5 2194 to WISE 0855-0714). A renamed object's page moves with its slug, and its
    old address moves there with a 301 (`/objects/andromeda` to
    `/objects/andromeda-galaxy`).
  - **Nearby stars** best known by a name SIMBAD spells otherwise (2026-12-12): Lalande 21185
    (SIMBAD's `LAL 21185`), Groombridge 34 A and B (`Gmb 34`), 1618 and 1830, Struve 2398 A
    and B, Kruger 60 with its A and B, Luyten 726-8, Lacaille 9352 (else the archive's host
    name GJ 887), Kapteyn's Star (else "Kapteyn"), van Maanen's Star (else "vMA 2") and Van
    Biesbroeck's Star. Aliases make "Luyten 726-8 A", "Luyten 726-8 B" and "Luyten 789-6"
    resolve (to UV Cet's pair and EZ Aqr). A pair SIMBAD has no object for gives its name to
    its brighter star as an alias ("Groombridge 34", "Struve 2398").
  - **An IAU name canonical naming would pass over:** among SIMBAD's proper names it takes
    the shortest, so μ Cep would be "Erakis", not the Garnet Star that the IAU's Working
    Group on Star Names approved on 2024-09-19 (decided by the user on 2026-12-06). Erakis
    still resolves.
    - **All of its 2022-04-04 catalog's 451 names resolve** (2026-12-29, 282 before). SIMBAD
      holds the ones it has no plain `NAME` for as `NAME-IAU Malmok`, 366 of them, planets'
      and newer names included, and 0029 taught `normalize_identifier` that marker. Their
      namespace is `name-iau`, which canonical naming doesn't read, so WASP-39 isn't
      renamed Malmok. One, Mazaalai, SIMBAD misspells, so it is a curated alias.
    - **Six stars are shown by theirs,** as display names, where SIMBAD's proper name is
      another spelling or name: Rigil Kentaurus (was Rigel Kentaurus), Hadar (Agena), Alkaid
      (Alcaid), Alpheratz (Sirrah), Meissa (Heka) and Celaeno (Celeno). The old names still
      resolve.
    - Left as they were: Altarf (the IAU's Tarf) and Asmidiske (Azmidi), and T CrB, E Hya
      and G Sco, whose IAU names few use.
    - The catalog itself isn't hosted: SIMBAD's copy follows the IAU's list with each
      monthly refresh.
  - **Mapping catalog words in `normalize_identifier` instead** ("Lalande" to `LAL`) was
    ruled out: SIMBAD's `KR 60` is a radio source, not Kruger 60, and a changed function
    makes the next SIMBAD delta recompute all of `simbad.ident`'s keys, unless its migration
    recomputes the keys it changes and moves the releases' fingerprint, as 0025 does (under
    Names resolve, below).
  - **Production needs** `pnpm ingest:prod migrate` (0024, 0025), then
    `pnpm ingest:prod literature`, `names` and `identity`, before the API's deploy. Since
    0029 the order matters: `migrate`, `names`, `identity`, then the API. The new API
    orders by a column 0029 adds, while the old one works with it; and `identity` reads the
    `object_type` column only a new `names` release has.
- **Names resolve through `resolve_identifier`** (SQL, `db/migrations/0006`, `0016`): the query
  is normalized (`normalize_identifier`: case, spacing, punctuation, Greek letters and their
  names, constellation genitives), matched against our identifiers and SIMBAD's, and ranked by
  `standing`, then confidence, then `letter_match`, then `name_match` (how closely the query matches the
  object's own names), then `citations`. A tie on all but the last is a 300
  `ambiguous_identifier`, unless citations break it (below); otherwise the best wins and the
  rest are `other_candidates`, each with its `citations`.
  - **`standing`** (0029, 2026-12-29) is 1 for most candidates:
    - **2 when the query is a name curated for the object** (display name or alias).
    - **0 for an empty SIMBAD record beside the real object.** SIMBAD has 72,910 objects with
      no position. Some are leftovers sharing a name with the object meant: `V* alf Aur`
      beside Capella, so "alpha Aurigae" found nothing useful, nor did "pi Gruis", "delta
      Lyrae", "delta1 Orionis" or "NGC 4258" (M 106).
    - A record without a position gives way only to one with a position that the query names
      more exactly, or as exactly if no fewer papers cite it: as SIMBAD writes the identifier, then but for capitals, then
      without its marker. So `V* alf Aur` still finds the leftover, and "VV 34" isn't taken from
      a galaxy by a variable star's position. It stays in `other_candidates`.
    - Only 248 names are shared by a record with and one without a position, so nothing else
      can change.
  - **Citations break ties** (`citations`, SIMBAD's `basic.nbref`, 0017): the first of tied
    candidates wins when SIMBAD lists at least 10 times as many publications for it as for
    the next (`CITATION_FACTOR` in `objects.ts`), and `resolution.chosen_by` says
    `citations`. "M 87" is the galaxy (7,986) over the variable star `SV* M 87` (4). Close
    pairs stay ambiguous: "tau CMa", the star (443) or the cluster NGC 2362 (434). Of the
    229 SIMBAD proper names several objects share, the rule decides 70.
  - **A loose match** (0017) when nothing matches exactly: the query's letters and digits
    alone (`loose_key`) against `name_lookup`, the loose keys of SIMBAD's proper names and
    our own names, aliases and display names (about 23,000). "Stephenson 218", "Stephenson 2
    18" and "Westerlund 126" find Stephenson 2-18 and Westerlund 1-26, with `match: loose`.
    Designations are left out: their loose keys collide (`BD+12 345`, `BD+1 2345`) and they
    number 73 million. The designations completion reads from `name_lookup` (below) are left
    out too (`not n.designation`, 0024): by its letters "Betel" is BE Tel. Identity sync
    rebuilds the table (`refresh_name_lookup()`).
  - **Suggestions for a name nothing matches** (0018): "Betelguese" is a 404 whose
    `details.suggestions` (`UnknownIdentifierError`, on every route that resolves an
    identifier) offer Betelgeuse. `suggest_names()` ranks the same `name_lookup` names by
    trigram similarity (`pg_trgm`) of their loose keys, at least 0.3, one per object, most
    alike first and then most cited, up to 5 (`MAX_SUGGESTIONS`). A suggestion is never taken
    for a match. Object ids get none, nor do queries under three letters and digits.
    - Tried on 24 misspellings on 2026-12-01: the intended object came first for all, from
      0.33 ("Rigle") to 0.75; unrelated names crowd in below 0.30.
    - **Designations are suggested too** (0024), compared as written (`compact`, "Alpha
      Centauri" without spaces), not by loose key, and only at 0.5 or more
      (`designation_similarity_min()`). Short loose keys look like too much: by them "Spika"
      suggested S Pic before Spica; below 0.5, "Siruis" suggested S Gruis (0.40). Wanted
      matches score 0.5 or more ("Mu Cephii", "R Lepores"). On 2026-12-17, of 40
      misspellings, the 10 of designations (UY Scutti, Alpha Centuri) went from wrong or none
      to right first, and the 30 of proper names were unchanged.
    - `POST /objects/resolve` gives a not-found entry its `suggestions` too, in one query
      for the batch.
    - The apps offer them: "Did you mean" in `QueryProblem` (lookup and the other single-query
      apps) and in the size comparison's problem card; the batch resolver links them on the
      row (new tab) and writes them in the export's note. Choosing one in the batch resolver,
      as an ambiguous line's candidate is chosen, isn't built.
    - Production needs `pg_trgm`, which PlanetScale lists as supported; the migration
      creates it.
  - **Completion as a name is typed** (`GET /names?q=…&limit=…`, `names.ts`, 0019, 0024):
    for search boxes. `complete_names()` reads `name_lookup`, each object once by its best
    name, ranked:
    1. a name starting with the query as typed (spaces and punctuation aside);
    2. a name with a word starting with it as typed ("Centauri" in Proxima Centauri);
    3. and 4. the same with both normalized ("alpha Cen" against "alf Cen …");
    5. names that look like it ("Betelgu"), only when nothing ranks higher.

    As typed comes first because normalizing abbreviates what a person is typing out:
    "Proxima Cent" is `proxima cent`, which no normalized name (`proxima cen`) starts with.
    Within a rank, the most cited object first, read from `name_lookup.citations`, which
    `refresh_name_lookup()` fills. A query needs two letters or digits (one matched thousands
    of names: 220 ms); from two it takes 18 to 25 ms.
    - Each completion's `query` is what to request the object by: its name when the name
      resolves to it (`resolveOutcomes`, so the two always agree), else its id ("Fomalhaut
      b" the planet, which the name resolves past to the star Fomalhaut B).
    - **The designations that serve as names are completed, written out** (0024, on the
      user's report on 2026-12-17 that UY Scuti and VY Canis Majoris led elsewhere):
      SIMBAD's Bayer, Flamsteed, variable-star, Wolf and Ross designations of linked objects
      (`SIMBAD_NAME_DESIGNATIONS`, confidence 0.9 or more), about 62,000 beside the 23,000
      names.
      - Each row keeps SIMBAD's identifier and gains `written`, as people write it
        (`written_designation()`: `UY Sct` as UY Scuti, `alf Cen A` as Alpha Centauri A,
        `tet01 Ori C` as Theta1 Orionis C), which completion matches and shows. Every written
        form normalizes as its identifier does, so it resolves to the same object;
        `names.test.ts` holds that.
      - `plain_name()` folds accents, so "Tau Bootis" completes to Tau Boötis.
      - The rebuild reads a partial index on each SIMBAD release's designations
        (`<table>_designations`, which the SIMBAD ingest builds), and builds `name_lookup`'s
        indexes after loading it: about 10 s locally, against 2.5 s before.
      - Before, "UY Scuti" offered the look-alike UYSO 1, "VY Canis Majoris" its component
        VY CMa A, "Alpha Centauri" alf Cae BC. Of 68 popular searches on 2026-12-17, 17
        offered a wrong object first and 14 nothing; now 66 offer what they resolve to. The
        other two, Cygnus X-1 and Tabby's Star, resolve since the curated names (above).
    - **The object the whole query names comes first** (`typedObject` in `names.ts`): what
      was typed is resolved as `GET /objects` would, against stored objects only (no Gaia
      reads), and that object leads, by its own completion when it has one. Otherwise it's
      added with `match: resolved` ("HD 206936", which no name list holds), and look-alikes
      go, since a name that resolves is no typo. So picking the first completion and
      pressing Enter agree.
      - Not for a loose match ("Stephenson 218", which completion finds anyway).
      - Still not completed: designations of other kinds ("NML Cyg" resolves typed whole,
        but "NML C" finds nothing).
    - **Production needs migration 0024** (`pnpm ingest:prod migrate`), which builds the
      SIMBAD release's designation index (7 s locally) and rebuilds `name_lookup`, and the
      API's deploy. Either may go first: `complete_names()` keeps its columns.
  - **Mu and nu are Greek letters unless written in capitals** (`letter_match`, 0016).
    Normalizing folds case, so `mu cep` is both μ Cephei and the variable star MU Cep, in 70
    constellations (only mu and nu: XI and PI aren't GCVS names). "Mu Cephei", "mu Cep" and
    "μ Cep" resolve to the Greek-letter star; "MU Cep" and "V* MU Cep", in capitals as GCVS
    writes variable stars, to the variable. The other reading stays in `other_candidates`.
    An integration test holds both directions.
  - **CL before a constellation alone is a variable star's name** (0025, 2026-12-17).
    Normalizing drops the `Cl` SIMBAD writes before a cluster's catalog name (`Cl Melotte
    22` is Melotte 22), and it dropped the CL of GCVS's 71 `V* CL <constellation>` too, so
    "Orion" resolved to CL Ori, "Tau" to CL Tau and "Delta" to CL Del. Now CL stays when
    all that follows it is one constellation, however written ("CL Tauri", "CL Canis
    Majoris"). Of SIMBAD's 13,088 identifiers with the marker, only those 71 changed key.
    "Orion" and "Delta" now name nothing (suggestions), "Tau" the Taurus Complex.
    - **Changing `normalize_identifier` without recomputing every key:** a key changes only
      where it was a lone constellation's abbreviation, so 0025 finds the rows by the
      `normalized` indexes and rewrites them in SIMBAD's release tables,
      `object_identifiers` and `name_lookup` (83 ms locally). It then gives the SIMBAD
      releases it fixed the new function's fingerprint (`metadata.normalizer`), so the next
      delta doesn't recompute all 73 million keys (`_build_delta` in `simbad.py`). A later
      change can do the same where it can bound the keys it changes. Don't run such a
      migration during a SIMBAD ingest, whose snapshot records the old fingerprint.
    - Production needs `pnpm ingest:prod migrate` before the API's next deploy: completion
      (`typedObject` in `names.ts`) no longer sets CL variables aside itself.
- `POST /objects/resolve` resolves up to 100 identifiers. Each gets its own status: `resolved`,
  `ambiguous`, `not_found` or `invalid`. A resolved entry carries the object's position as
  `GET /objects/{identifier}` gives it (`positionsOf` in `objects.ts`, one query per batch).
- `GET /objects/{identifier}/planets` lists the planets that orbit the object (`object_relations`).
- `GET /objects/{identifier}/members` and `/parents` follow SIMBAD's hierarchy (`simbad.h_link`),
  with membership and reference.
- `GET /objects/{identifier}/solutions` lists every published parameter set from the NASA
  Exoplanet Archive: `nea.ps` for planets and `nea.stellarhosts` for stars.
- `GET /objects/{identifier}/system` (`system.ts`) returns a star's whole system in one response:
  - the system object;
  - each star (one level of SIMBAD's hierarchy) with its measurements and planets;
  - planets that orbit the system as a whole.

  A planet is replaced by its host star. A star filed under a stellar parent belongs to that
  parent's system. Non-stellar objects return 422 `not_a_system`.
- `GET /objects/{identifier}/classifications` lists every type SIMBAD assigns the object
  (`simbad.otypes`). Each comes with its definition, its canonical mapping, and its origin, both as
  published and parsed into an identifier and/or bibcode. `metadata.current_types` gives SIMBAD's
  main type and the canonical type, with the catalog that set it.

**Types** (`classifications.ts`)

- `GET /types` lists Arcosmos's canonical types and SIMBAD's types (`simbad.otypedef`). The mapping
  between them is read live from `simbad_object_type()`.
- `GET /types/{otype}` gives one type, with its ancestors, subtypes and candidate types.
- **Candidate types map to no canonical type**, so nothing is typed as what it only might be.
  - But an object whose main type is a candidate takes the canonical type of what it's a
    candidate for, when one of its confirmed SIMBAD types maps to the same type
    (`_simbad_type` in `identity.py`, `simbad_candidate_type()`, `db/migrations/0020`).
  - Aldebaran (`LP?`) and Stephenson 2-18 (`s?r`) are also typed `*`, so they are stars: the
    doubt is which kind of star. A planet candidate stays untyped unless SIMBAD also calls it
    a planet.
  - Measured on 2026-12-01: identity sync typed 1,826,873 objects this way, 1,791,690 of
    them stars and 30,061 galaxies. 257,758 objects with a candidate main type stay untyped.
    Untyped, the lookup called the stars unclassified and drew no portrait.

**Spatial** (`nearby.ts`), all on the `nearby.stars` table (CNS5 and GCNS, to about 100 pc)

- `GET /objects/{identifier}/nearby?radius=10 ly` lists stars within a 3D radius, nearest first,
  and takes `has_planets=true`.
- `GET /sky/nearby?ra&dec&distance&radius` does the same around a point.
- Each star found carries its `photometry` exactly as `GET /stars` gives it. The two share
  `photometry()` and its SQL (`PHOTOMETRY_COLUMNS`) in `nearby.ts`, and the schemas in
  `schemas.ts`.
- `GET /objects/{identifier}/distance/{other}` gives the distance between two stars.
- A planet is replaced by its host star. An object outside the table returns 422
  `outside_coverage`.
- Which object each nearby star stands for comes from `nearby.star_objects`
  (`db/migrations/0007`), which names results, counts planets and finds a target's row. Identity
  sync rebuilds it with `refresh_star_objects()`, so run `pnpm ingest identity` after loading a
  new nearby-stars release. Until then the stale links match nothing, and results come back
  unnamed.
- Each link also holds its object's canonical name (`canonical_name`, `db/migrations/0015`),
  copied when the links are rebuilt, after identity sync names the objects. `GET /stars/all`
  reads names from there, since looking 270,000 up in `astronomical_objects` (22 million rows,
  random UUID keys) took 4.5 s warm per request.

**Cone search** (`cone.ts`), angular, on every object with a position

- `GET /sky/cone?ra&dec&radius=30 arcsec` and `GET /objects/{identifier}/cone?radius=…` list
  objects within an angle, nearest first, with cursors. The radius is at most 1 deg.
- **Two pixel sources** (`db/migrations/0008`):
  - SIMBAD's `basic.hpx`, through a per-release index that the SIMBAD ingest builds.
  - `sky_index_fallback`, for the 18,404 SIMBAD objects with no `hpx` and the 319 objects with no
    SIMBAD record. Identity sync refreshes it, and `pnpm ingest sky-index` refreshes it alone
    (`ingest/src/arcosmos_ingest/sky_index.py`).
- **How a query runs:** the cone becomes merged pixel ranges (`coneRanges`), with one index range
  scan per range. `OFFSET 0` stops the planner from replacing those scans with a full-table scan.
  An exact haversine test follows.
- **Positions are as published**, with no proper motion applied. An object cone is drawn on the
  target's SIMBAD position (J2000) when it has one, so the center and the results share an epoch.

**Cross-match** (`match.ts`, `db/migrations/0021`): `POST /sky/match` takes up to 100 positions
and a radius, and gives the objects within it of each, nearest first. Built 2026-12-02 on the
user's choices: SIMBAD positions moved by proper motion, every object within the radius up to a
limit, 100 positions at one request per 10, and stored objects only for now.

- **The request:** `positions` (`ra`, `dec`, and an optional `epoch` as a Julian year, J2000 when
  left out), `radius` (an angle, at most 60 arcsec) and `limit` (per position, default 5, at
  most 50).
- **What it searches:** what the cone search does, by the same pixels and the same exact test.
  At J2000 its answers equal the cone's, which `integration/match.test.ts` holds, and all the
  positions go in one SQL statement.
- **Gaia comes later.** Gaia sources aren't searched yet; they join with the Gaia cone search.
  Adding them, or DR4, is an optional request field, so it breaks nothing.
- **Epochs.** SIMBAD's positions are at J2000. Each SIMBAD candidate is moved to the
  position's epoch before the exact test, rigorously: by its proper motion, and its parallax
  and radial velocity where SIMBAD gives them, with `moveStar` from `@arcosmos/astronomy`
  (Astropy's `apply_space_motion`, ERFA's `pmsafe`). The answer gives `position` as published
  and `moved`, where it was moved to, with an uncertainty from the position's and the proper
  motion's larger errors.
  - A star coming nearer speeds up on the sky: by 2100 Barnard's star is 6.5" further along
    than its proper motion alone takes it.
  - PostgreSQL can't move a star as ERFA does, so at another epoch the search splits in two
    (`searchMoving`). The database keeps each candidate that could be within the radius once
    moved: its proper motion times the years, raised by its parallax and radial velocity
    (`REACH_MARGIN`, and more for a star coming nearer). The Worker streams those rows
    (postgres.js `forEach`), moves each, keeps each position's count and nearest `limit`, and
    a second query reads the details of those kept. A crowded batch has hundreds of thousands
    of candidates, too many to hold in a Worker at once.
  - To find stars that moved into the radius, the pixel search reaches 0.5"/yr further for
    each year between the epochs (`FAST_MOVER_MAS_YR`, times `REACH_MARGIN`).
  - Faster objects are kept in `sky_fast_movers` (5,613 at 500 mas/yr or more, Barnard's star
    the fastest at 10.4"/yr). Each position at another epoch finds them by declination, within
    twice their proper motion times the years, then holds each to its own reach. Identity sync
    rebuilds the table (`refresh_sky_fast_movers()`).
  - A star's planets share its position and proper motion in SIMBAD, so they match beside it.
- **Statuses**, per position, in the order sent: `matched` (with `total` and the nearest up to
  `limit`), `unmatched`, or `invalid` (a coordinate or epoch out of range: 1900 to 2100). The
  shape of the body itself is checked as usual, a 400 when wrong.
- **Cost:** one request per 10 positions, rounded up (`batchCost`), as batch resolve.
- **Measured locally on 2026-12-04,** with the rigorous motion:
  - 100 positions across the sky take 70 ms at J2000 and about 100 ms at another epoch.
  - The worst case is 100 positions on a 4" grid in the cores of M 13 and the Galactic center,
    at 60" with a limit of 50: 169,562 objects within the radii, 5,000 returned, 2.6 to 2.8
    MB. That takes 1.5 s at J2000 and 1.2 to 1.3 s at 1900, 2016 or 2100.

**Stars** (`stars.ts`, `stars-schemas.ts`, `stars-all.ts`), on the same `nearby.stars` table

- `GET /stars` searches the table, sorted, with cursors. It filters on:
  - distance from the Sun;
  - apparent Gaia G magnitude;
  - derived absolute G magnitude;
  - BP−RP color;
  - `parallax_over_error_min`;
  - `has_planets`.
- Magnitudes and colors take the signed unit `mag` (`MAGNITUDE` in `quantities.ts`).
- `absolute_g_mag` is G + 5 log10(parallax / mas) − 10, with a first-order uncertainty. That
  uncertainty is null where G's error isn't carried, which is every GCNS row; `parallax_uncertainty`
  gives the parallax term.
- No extinction correction is applied.
- **The bright stars Gaia has no G for** (137 CNS5 rows: Sirius A, Vega, Altair, Procyon)
  carry CNS5's G and G − RP from Hipparcos instead (`GHIPmag`, `G-RPHIP`), as
  `photometry.g_mag_from_hip` and `g_rp_from_hip`, with `absolute_g_mag_from_hip` derived from
  them (nearby-stars build 2).
  - They're kept apart from Gaia's `g_mag` and `bp_rp`, and no bound or sort reads them.
  - CNS5 gives them only where it has no Gaia G, so a star has one or the other.
  - G − RP isn't BP − RP: it spans about a third of the range. The apps color these
    stars by G − RP's own temperature table (`G_RP_TEMPERATURE` in the frontend's
    `nearby/stars.ts`).
  - About 966 rows still have no G of either kind: mostly brown dwarfs (Luhman 16, WISE 0855),
    faint GCNS companions, and the Sun's own row.
- The ingest could carry more errors: CNS5's BP and RP errors, and GCNS's G errors.
- `GET /stars/bright` (`bright-stars.ts`) lists the Hipparcos stars (`hipparcos.stars`, the
  2007 new reduction, VizieR I/311), brightest first by Hp, with cursors. `hp_mag_max` keeps
  the stars at least that bright: `3 mag` gives 165. It is a table of its own, not part of
  `nearby.stars`: the stars that look brightest are mostly luminous and far (Betelgeuse,
  Rigel, Antares, Deneb), too bright for Gaia and beyond 100 pc.
  - Position (converted from radians), parallax, Hp, B−V and V−I are as published.
  - `photometry.gaia_estimate` is derived (`hipparcos-photometry.ts`): the G, BP − RP and
    absolute G Gaia would have measured, by Gaia EDR3's own relations (Riello et al. 2021,
    A&A 649, A3, Table C.2), each used only in the color range of Table C.1.
    - G is Hp plus G − Hp from B−V (scatter 0.024, plus the color's error through the slope)
      or from V−I (scatter 0.082, no published error), whichever is the more certain.
      Betelgeuse's B−V has an error of 0.51, so it takes V−I.
    - **Sirius and Canopus take G from SIMBAD's V** (2026-12-28, after the lab review: the
      Nearest and brightest lab had Sirius at G −1.06, CNS5's, where it is about −1.5).
      Hipparcos's detector saturated on the brightest stars: Sirius's Hp is about 0.37 mag
      too faint (Bohlin 2014, AJ 147, 127, Sect. IV.2).
      - **Which stars:** those brighter than Hp 0 (`HP_SATURATED_BELOW`). Checked against
        SIMBAD's V, Sirius's G from Hp is 0.39 mag fainter than from V and Canopus's 0.15. For
        16 stars from Vega to Dubhe the two differ by −0.01 to 0.12, within about twice the
        relations' scatter.
      - **How:** G is V plus G − V from B−V (Riello et al. 2021, scatter 0.048), and
        `g_mag.from` is `v`. The V used is `photometry.v_mag`, with its paper and SIMBAD
        record, null for every other star.
      - Without a V (the local database has no `simbad.flux`) or a B−V with an error, the
        estimate stays Hp's.
      - Sirius's G went from −1.12 to −1.51, Canopus's from −0.64 to −0.80.
      - **Not changed:** CNS5's own `g_mag_from_hip` for Sirius (−1.06), which the
        nearby-stars table publishes and the H–R diagram, the Milky Way map and
        `/nearest-stars` show as published.
    - BP − RP is from V−I. Null outside −0.5 to 3.5.
    - No extinction correction, which matters at these distances.
  - The file has no null marker: zeros in B−V, its error and V−I together mean no color
    (`hipparcosColorless` in `measurements.ts`), and an error of zero beside a color means
    none given. About 4,000 parallaxes are zero or negative.
  - **`distance_from_sun` is the star's object's derived distance** (`distancesOf` in
    `distances.ts`, 2026-12-17), so a star sits where its object page puts it: Betelgeuse at
    MacLeod et al. 2025's 5.8 mas (172 pc), not Hipparcos's 6.55 (153 pc). A star with no
    object gets 1000 / its Hipparcos parallax at 5 sigma or better; null otherwise. The
    inputs' catalogs join `metadata.catalogs`. It replaced a distance from Hipparcos's
    parallax alone, a breaking change made while nobody used the API (the changeset
    `distance-from-sun`).
    - A page's objects are read together: `readRecords` reads each record table once for
      all of them (`readRecordsOf`, `readCompanionsOf` in `measurements.ts`), and Gaia DR4
      only for objects whose stored records don't settle the distance (`distanceSettled`):
      four columns at the source's location (`gaia().dr4Parallax`, `DR4_PARALLAX_COLUMNS`).
    - `gaia_estimate.absolute_g_mag` is computed at that distance, and its
      `parallax_uncertainty` is the distance's share of its error.
  - `nearby_star` names the star's row in `nearby.stars`, through its object and
    `nearby.star_objects`, so a client joining the two lists doesn't count a star twice.
  - Identity sync links Hipparcos stars to objects by HIP number (`_link_hipparcos`), so run
    `pnpm ingest hipparcos` then `pnpm ingest identity`. `GET /objects/{identifier}` then
    lists Hipparcos's parallax, proper motion, Hp and colors among the measurements.
- `GET /stars/all` (`stars-all.ts`) is every row of the table at once (332,004), as an Apache
  Arrow IPC stream (`application/vnd.apache.arrow.stream`), about 25 MB (12 MB gzipped). The
  same table as JSON pages would be 333 pages and about 380 MB. The H–R diagram reads it.
  - The columns are those a 3D map or a bulk match needs: catalog and record (the key), ICRS
    x/y/z, BP−RP, absolute G, parallax over error, planet count, GJ, component, HIP, the
    object's canonical name, and the Hipparcos-based G − RP and absolute G (added last, so the
    others keep their places). Positions and magnitudes are float32 (documented). Each field's
    metadata gives its unit and description; the schema's metadata holds `catalogs`, as JSON.
  - It reads 50,000 rows at a time, each read one record batch, so the Worker never holds
    every row as an object, in about 1.6 s locally. Planet counts are read once, apart from
    the rows: joined to a keyset batch, the planner takes the range for one row and rescans
    the hosts per star (23 s instead of 0.9 s). Names come from `nearby.star_objects`.
  - **Don't use Arrow's builders** (`vectorFromArray`, `makeBuilder`) in the Worker: they
    generate code with `new Function`, which Workers forbid ("Code generation from strings
    disallowed"). The tests don't catch it, since their runtime allows it. Write columns with
    `makeData` (`utf8` in `stars-all.ts`).
  - The response cache keeps it like any other answer, so the database answers it once per
    location per data change. It counts as one request.

**Catalogs** (`catalogs.ts`)

- `GET /catalogs` and `/catalogs/{id}` cover releases, licenses, citations and column
  documentation.
- `GET /catalogs/{id}/records/{key}` returns one row as published. A JMDC record returns all
  of its rows, in `rows`. A `gaia-dr3` or `gaia-dr4` record is read from the Gaia tiles, for
  any source id (DR4's with its astrophysical parameters, after the core columns).
- A `gaia-dr4-exoplanet-candidates` record is a candidate by its id (`Gaia-ASOI-00047`), or
  the rows one of the tables behind it holds for a source, as `<table>:<source_id>`
  (`nss_two_body_orbit:…`), which is what each solution's `source.record` names. Array
  columns are written as PostgreSQL writes them (`{0.1,-0.2}`).

**Exoplanets** (`exoplanets.ts`)

- `GET /exoplanets` searches the archive's composite planets (`nea.pscomppars`), sorted and with
  cursors. It filters on distance, radius, mass, orbital period, equilibrium temperature,
  insolation, discovery method and discovery year.
- Each bound compares the published nominal value.
- A limit value counts only toward a bound it settles: an upper limit can meet `_max`, a lower
  limit `_min`.
- `calculated=exclude` ignores values the archive calculated itself.
- **Two distances** (2026-12-29, ARC-49). `distance_min`, `distance_max` and `sort=distance` use
  the archive's `sy_dist`, as v1 fixes them. It is mostly the TESS Input Catalog's, and wrong for
  some nearby hosts: Lalande 21185 is at 5.68 pc there, Luyten's Star at 5.92 and Gl 725 B at
  6.84, against 2.55, 3.79 and 3.52. So `host_distance` was added, with `host_distance_min`,
  `host_distance_max` and `sort=host_distance`.
  - It is the host's derived distance (`derived`, under Objects), by the same code:
    `hostDistances` in `distances.ts` reads the hosts' parallaxes and distances and gives them to
    `distanceFromSun`. A search that uses it works it out for all 4,857 hosts on each request;
    any other, for its page's.
  - **Its source is always given,** in `method` and `inputs`. SIMBAD's parallax settles 4,460
    hosts, and Gaia DR4's places 56 (Kepler-1652: 2,840 ly, where the archive has 820). For 329
    nothing has a 5-sigma parallax, so it is the archive's `sy_dist` (`published_distance`). 12
    have none: null, which no bound passes and the sort puts last.
  - **It is the distance the host's own page gives, for every host** (2026-12-30, ARC-56).
    `GET /objects` reads DR4's parallax from the tiles on R2, which thousands of hosts in one
    request can't, so ingestion copies it to `planet_host_dr4` (`planet_hosts.py`,
    `db/migrations/0033`), a row per DR3 source.
    - `pnpm ingest identity` runs it after each sync, since a new host's identifiers come from
      there. Only sources without a row are read: 2 minutes the first time, for 4,539. It needs
      R2's settings, and `pnpm ingest planet-hosts` runs it alone.
    - The rule for which DR4 source a DR3 one is stays the API's (`dr4Of`): a source found by its
      number alone carries both positions, for `sameSourceByPosition`.
    - Checked against `GET /objects` on the real tiles on 2026-12-30: all 397 hosts DR4 could
      change agree, and 75 others.
    - Production needs `pnpm ingest:prod migrate` (0033), then `planet-hosts`, before the API's
      deploy, which reads the table.
  - 305 hosts differ from the archive's by more than 5%, 17 of them within 100 pc.
- `GET /exoplanets/all` (`exoplanets-all.ts`, 2026-12-13) is every planet of the composite
  table at once (about 6,500), as an Apache Arrow IPC stream like `GET /stars/all`, for the
  habitable zone chart. Each of ten quantities (insolation, the host's temperature and log
  luminosity, semi-major axis, eccentricity, period, radius, mass, equilibrium temperature,
  distance) comes as five columns: the value, `_error_plus` and `_error_minus` as published,
  `_limit` (`upper` or `lower`) and `_calculated`. Then `mass_basis` and
  `discovery_method` in GET /exoplanets's words, and the discovery year. Last, the host's derived
  distance in pc: `host_distance`, `_uncertainty`, `_method` and `_catalog`.
  - Values are float64, the archive's doubles exactly, where the stars' stream uses float32:
    about 2.5 MB, 0.92 MB gzipped (2026-12-29).
  - Ids are the planet's object and its host's, found as GET /exoplanets finds them. Rows are
    in name order, byte by byte (`collate "C"`), one record batch.
  - Each dictionary column has a dictionary type of its own, so each carries its own id in
    the stream. `utf8` comes from `stars-all.ts`.
- **Gaia DR4's exoplanet candidates** (`candidates.ts`, `candidates-schemas.ts`, built
  2026-12-13; [GAIA_DR4.md](GAIA_DR4.md), Exoplanet candidates). There are 9,595, each with
  the DR4 solutions it rests on, from `gaia_dr4_candidates.*`, which
  `pnpm ingest gaia-dr4-candidates` loads.
  - `GET /exoplanets/candidates` filters by method (`astrometry`, `transit`,
    `radial_velocity`, from the id's prefix), ESA's flags (`flagged=exclude`), confirmation
    and host distance, sorted by id or distance, with cursors.
  - `GET /exoplanets/candidates/{id}` takes the id as ESA writes it or loosely
    (`gaia-asoi-12`, `candidateId`).
  - `GET /objects/{identifier}/exoplanet-candidates` lists the candidates whose host is the
    object.
  - **Candidates are never objects,** and never join `/exoplanets` or `/planets`, whose
    meaning v1 fixes. Each gives its host as `GET /objects` resolves its source's DR4
    designation (`storedOutcomes` in `objects.ts`, one query per page): the stored object
    its DR3 counterpart names, else the DR4 source as an object of its own. The counterpart
    is ESA's, else the same number confirmed by position, applying `sameSourceByPosition` to
    the DR3 values the ingest stores beside each unlinked host (`same_number_dr3_*`).
    `gaia_source.dr3_matched_by` says which.
  - **Its values are measurements** from the candidate record tables in `measurements.ts`
    (`CANDIDATE_RECORD_TABLES`): each solution's orbit, each mass with ESA's probabilities
    that the companion is under 20 and 80 Jupiter masses, transits, and ESA's validation.
    ESA's `comments` become `flags` (REJECTED, SPURIOUS, SB2, REVIEW...) and
    `related_candidates`, shown, never dropped.
  - **A host's distance** is 1000 / parallax, as published: `gaia_source`'s, else the
    parallax of the first solution in `solution_types` that has one. ESA leaves
    `gaia_source`'s parallax empty for 18% of the hosts, which have an orbital solution.
  - ESA's list gives a DR3 id for 9 candidates carried over from DR3. The ingest finds their
    DR4 sources through the links build, so `candidate_source_id` and the host's DR4
    `source_id` can differ.
  - **643 hosts have no DR3 counterpart from ESA.** 629 of them are linked by their number
    and position (Gaia-ASOI-01310's host is Stein 2051 B). 435 of those are stored objects,
    beside the 5,386 hosts ESA's cross-match leads to one. The other 14 have no DR3 source
    of their number.
  - **Not built yet:** transit depth as a measurement (in mmag), the combined RV solutions,
    an MCP tool, and the apps.

**API keys** (`api-keys.ts`, `keys.ts`, `first-party.ts`, `session.ts`, `rate-limit.ts`,
`usage.ts`; `db/migrations/0009`, `0010`, `0011`, `0014`)

- A key is `arc_` and 32 base62 characters (the last six a tag; Rate limits, below), sent as `Authorization: Bearer <key>`. Only its
  SHA-256 is stored, so `POST /api-keys` shows the key once, in `secret`.
- **Every route needs a key.** Only `/api/v1/docs`, `/api/v1/openapi.json` and CORS preflights
  don't. A request without one is a 401 `api_key_required`. A malformed, unknown or revoked key
  is a 401 `invalid_api_key`. A blank `Authorization` header counts as none.
- **First-party clients** are Arcosmos's own apps. Each has its own key, marked by
  `api_keys.client` (such as `arcosmos-web`). There is one active key per client.
  - `pnpm ingest client-key <name>` creates the key, or rotates it: the old key is revoked at
    once, so put the new one in place straight away. It prints the key once.
  - **An isolate keeps a first-party key it looked up for a minute** (`FirstPartyKeys` in
    `keys.ts`, 2026-12-06), so a request the response cache answers for the site reads
    nothing from PostgreSQL. Before, every request looked its key up, so a crowd on one
    cached page still reached the database once per request. A rotated key is still accepted
    for up to that minute. A customer's key is looked up on every request, so a revoked one
    is refused at once and its quota is current.
  - A first-party key may send `X-Arcosmos-Visitor`, the visitor's IP address. An IPv6 address
    counts as its /64.
  - It may also send `X-Arcosmos-App`, an app label recorded with the request (`blob5` in the
    requests dataset, below).
  - And `X-Arcosmos-Session`, a signed-in visitor's session cookie, as the browser sent it.
  - A malformed value in any of these headers is a 400. From any other key, they are ignored.
- **Keys belong to accounts** (`api_keys.account_id`). A first-party key belongs to none, and
  every other key to exactly one (a check constraint). Keys from before accounts were deleted.
- **Only a signed-in person creates and lists keys**, through the website. `POST /api-keys`
  and `GET /api-keys` take the site's key plus `X-Arcosmos-Session`:
  - any other key gets a 403;
  - the site without a session gets a 401 `sign_in_required` (no `WWW-Authenticate`);
  - a session that is unknown, expired or signed out gets the same 401.
  - The presence checks run before the body is validated. The session itself is checked in the
    handler (`requireViewer`), so a malformed body is a 400 without a database read.
- An account may hold as many unrevoked keys as its plan's `max_active_keys` (2 on Free). The
  next is a 409 `key_limit_reached`. Creating locks the account row, so two requests can't both
  take the last place. Connections (an app the person allowed, `oauth_client_id` set; see
  OAuth, under The MCP server) are keys too, left out of the limit and the count.
- `GET /api-keys/{id}` (with usage by route) and `DELETE /api-keys/{id}` accept either the key
  itself, or the website for a member of the key's account. Anyone else gets the same 403
  whether or not the id exists. There is no per-request log for customers: it went with
  `api_requests` (`db/migrations/0014`). If one is wanted, build it on the requests dataset.
- **Rate limits** use the Workers Rate Limiting bindings in `wrangler.jsonc`.
  - An account's keys share one bucket, keyed by account id, on its plan's rate tier:
    `RL_FREE` (10 per 10 s), `RL_STARTER` (50), `RL_PRO` (200), `RL_TEAM` (500). A second key
    doesn't double an account's rate.
  - `RL_VISITOR` allows 600 per 10 s for each visitor of a first-party client. Without a
    visitor header, the client's key is the bucket. It is high because a school or campus can
    put a whole class behind one address. The limit runs before the response cache, but the
    cache answers most of those requests without the database.
  - `RL_GAIA` allows the same visitors 300 requests a minute that read the Gaia tiles
    (`gaiaAdmission` in `rate-limit.ts`). It counts once per request, at its first tile read
    (`readTiles` in `gaia-sources.ts`), so what an isolate has kept, the response cache and
    stored objects cost nothing against it. A customer's key isn't counted: their quota
    bounds them. Past it, a 429 `rate_limited` with `Retry-After: 60`.
    - It exists because a Gaia source nobody has asked for misses every cache and costs
      150-290 ms of CPU, and the site has no quota. A script walking source ids through the
      site was the costliest traffic the API could be sent: about $1,000 a month per address
      at RL_VISITOR's rate, about $80 at this one.
  - `RL_UNCACHED` allows the same visitors 300 data requests a minute that reach the
    database: what the response cache doesn't answer, so misses, POSTs, and everything in the
    5 minutes after a data change (`uncachedAdmission` in `rate-limit.ts`, mounted after the
    cache in `index.ts`, 2026-12-06). A hit costs nothing against it, nor does a customer's
    key. Past it, a 429 `rate_limited` with `Retry-After: 60`.
    - It exists because RL_VISITOR's rate, sent as uncached pages, is more than the
      database can serve (PS-80 is one vCPU), so one script could slow the site
      for everyone. A visitor reading pages makes a handful of such requests each.
    - Checked through the site on 2026-12-06: a made-up visitor was refused after about 160
      uncached lookups (two requests each), and the pages showing the refusal weren't kept by
      the page cache.
  - `RL_BAD_KEYS` counts keys that don't work, 30 a minute for each caller's address
    (`cf-connecting-ip`, an IPv6 one as its /64), since each unknown key costs a lookup
    (`key-guard.ts`, 2026-12-29). A binding counts whenever it's asked, so it is asked only once
    the database has refused a key: good keys never count.
    - An isolate remembers a refused key for a minute (at most 4,096 of them) and answers its
      401 without the database.
    - Past the limit, an isolate stops looking up keys it can't place from that address for a
      minute: a 429 `rate_limited` with `Retry-After: 60`.
    - **A good key is never refused for someone else's failures,** since many people can share an
      address. A key made by `POST /api-keys` ends in a tag, a MAC of the rest under
      `BETTER_AUTH_SECRET` (`issueKey`), so one made a moment ago is recognised. Older keys are
      among the 10,000 oldest, which an isolate lists at most once a minute, and only while an
      address is over the limit (`untaggedKeys`). First-party keys are on that list too, so only
      one made within the last minute could be refused, from such an address.
    - The tag lets nothing in: every key is still looked up. A key keeps the documented form.
    - The site's requests come over the service binding, with no address, so they aren't counted.
      A tool call through `/mcp` counts against its caller's address (`FORWARDED_HEADERS`).
  - Past the limit, a request is a 429 `rate_limited` with `Retry-After: 10`.
  - The limits are counted per Cloudflare location and are approximate, so they stop bursts.
    The API runs in one placed location (us-east-1, under the database clients below), so
    nearly every request counts in the same place. Monthly quotas (below) account for usage.
    `RATE_TIERS` in `rate-limit.ts` repeats each tier's limit for the reference and
    `GET /account`, so change both together.
- **Every request to a documented data route** is recorded once its key is accepted, including
  those refused afterwards (400, 404, 429). It is written after the response (`waitUntil`), so
  it never delays or fails a request. The account routes (`/api-keys`, `/account`) and the docs
  aren't recorded, so checking usage doesn't add to it. It goes to two places (`usage.ts`):
  - **Its detail, for every key:** a data point in Workers Analytics Engine (below). It serves
    debugging, support and app analytics. Nothing a customer sees reads it.
  - **Its counts, for a customer's key:** `api_usage_daily` holds one row per key, UTC day,
    method, route and status, with a count and the first and last request. It grows with keys,
    routes and days, not with requests, so it needs no pruning. The same statement adds to the
    account's month (`account_usage`, below). `GET /account` and `GET /api-keys/{id}` read it.
  - **A first-party key's requests** serve no customer and count toward no quota, so they write
    nothing to the database, and `GET /api-keys/{id}` shows no usage for one.
- **The requests dataset** is `arcosmos_requests` (binding `REQUESTS` in `wrangler.jsonc`).
  Cloudflare creates it on the first write, keeps three months, and samples each index on its
  own. A missing or failing dataset is logged, never a failed request.
  - Its columns are positional (`writeRequest` in `usage.ts`), so new ones go at the end:

    | Column | Holds |
    | --- | --- |
    | `index1` | the key's id; the sampling key, so the site's traffic never thins a customer's |
    | `blob1` | the method |
    | `blob2` | the route, as `/objects/{identifier}` |
    | `blob3` | the path with its query, cut to 2,000 characters |
    | `blob4` | the response cache's `X-Cache`, `HIT` or `MISS`, or empty when not consulted |
    | `blob5` | the app a first-party key names (`X-Arcosmos-App`, such as `lookup`), else empty |
    | `blob6` | the key's account, empty for a first-party key |
    | `blob7` | what made the request for the caller: `mcp:<tool>` for an MCP tool's call (see The MCP server), else empty |
    | `double1` | the status |
    | `double2` | the duration in milliseconds |
    | `timestamp` | when the point was written, just after the response |

  - Read it with Cloudflare's SQL API, using an API token with the account permission
    **Account Analytics: Read**. Analytics Engine samples heavy traffic, so count with
    `SUM(_sample_interval)`, never `COUNT()`. Requests per app over the last 7 days:

    ```sh
    curl "https://api.cloudflare.com/client/v4/accounts/<ACCOUNT_ID>/analytics_engine/sql" \
      --header "Authorization: Bearer <API_TOKEN>" \
      --data "SELECT blob5 AS app, SUM(_sample_interval) AS requests
              FROM arcosmos_requests
              WHERE timestamp > NOW() - INTERVAL '7' DAY AND blob5 != ''
              GROUP BY app ORDER BY requests DESC"
    ```
- **`GET /account`** (`account.ts`) is an account: its plan, this month's quota, its keys, and
  its usage over the last `USAGE_DAYS` (30) days, today included, in UTC days. Usage gives
  totals, counts by status class, every day (zeros included), routes, and keys.
  - Called with one of the account's keys, it describes that key's account, with `role` null.
  - The website calls it for someone signed in. The site's key without a session gets a 401.
- The frontend's `/api-keys` page is the key console, for someone signed in only. Its loader
  sends anyone else to `/sign-in?redirect=/api-keys`, so the header's "Get API key" leads
  there too. It lists the account's keys, each with its totals, and shows a new key's secret
  once, in the page only. Usage in detail is on `/account`.
  - Its server functions (`server/api-keys.ts`) send the session cookie with `api(app, { session })`.
  - The ones that change something are POSTs, and another origin's page can't call them (Security
    headers, below).
  - It clears the localStorage copies the page kept before accounts.
- The frontend's `/account` page shows `GET /account`: this month's quota (the lead figure, with
  a meter), errors, keys in use, a bar chart of requests per day (`components/account/`), and
  tables by route and by key.
  - It is rendered on the server, so its numbers and dates use a fixed locale and UTC
    (`components/account/format.ts`). That way the server's render and the browser's match.
  - At its foot, a person deletes their account (Deleting an account, below).

**Plans and quotas** (`quota.ts`, `period.ts`, `key-lookup.ts`, `rate-limit.ts`;
`db/migrations/0013`)

- **Every account has a plan** (`accounts.plan_id`, default `free`). The `plans` table sets
  monthly requests, the rate tier and the key limit. Prices are Stripe's, named by lookup key
  in `plan_prices` (Billing, below).

  | Plan | Price | Requests / month | Burst | Keys |
  | --- | --- | --- | --- | --- |
  | `free` | $0 | 10,000 | 10 per 10 s | 2 |
  | `starter` | $19 / mo | 250,000 | 50 per 10 s | 5 |
  | `pro` | $49 / mo | 2,000,000 | 200 per 10 s | 10 |
  | `team` | not offered yet | 10,000,000 | 500 per 10 s | 25 |
  | `pilot` | $0, by hand | as Pro | as Pro | 10 |

  The free plan is a sandbox, and production use belongs on Starter or above. The pricing
  page (`frontend/src/routes/pricing.tsx`) repeats the numbers, so change them together. Team
  waits for accounts with several members.
- **A plan is bought through Stripe** (Billing, below), or **given by hand**, such as a pilot:
  `pnpm ingest plan <account> [<plan>]` shows an account, or moves it to a plan. The account is
  named by its id or its owner's email. The move applies from the account's next request. It
  refuses an account a Stripe subscription grants a plan to, since the webhook sets that one.
- **The quota is per calendar month in UTC** (`account_usage`, one row per account per month,
  so a month starts at zero with no reset job).
  - The key lookup reads the plan and the month's count with the key, one query per request.
  - Once the count reaches the quota, a counted request is a 429 `quota_exceeded`, with details
    and a `Retry-After` until the month ends. A request that starts under it completes, so the
    count can pass the quota by what was in flight.
- **What counts:** exactly the requests `api_usage_daily` counts (documented data routes),
  except answers with a 429 or 5xx status. The month's count goes up in the same statement as
  the daily count, after the response.
  - A batch resolve costs one per 10 identifiers, rounded up (`requestCost`, set by the route).
  - The account routes (`/account`, `/api-keys`) are neither counted nor refused, so an
    account over its quota can still see its usage and manage its keys.
  - First-party keys have no account and no quota.
- **Quota headers:** every counted response carries `X-Quota-Limit`, `X-Quota-Remaining` (after
  this request, approximate while others are in flight) and `X-Quota-Reset`. CORS exposes them.
- **The data routes' 429** documents both `rate_limited` and `quota_exceeded` (`commonErrors`).
  The account routes' 429 is `rate_limited` alone (`signedInErrors`).

**Billing** (`api/src/billing/`, `db/migrations/0028`; Linear ARC-5, built 2026-12-28 on the
user's choice of Stripe). A signed-in account owner buys Starter or Pro through Stripe's
Checkout, and changes plan, cancels or updates a card in Stripe's billing portal.

- **Sandbox only until ESA authorises commercial use of Gaia's data** (ARC-2): a live key
  (`sk_live_`, `rk_live_`) is refused (`LIVE_MODE_ALLOWED` in `stripe.ts`), and so is a
  live event. Production has no Stripe key, so the pricing page sells nothing there. With a
  sandbox key the page says it is test mode.
- **The sandbox** is Stripe's Arcosmos sandbox (`acct_1Url1UFrTuWM6vUI`):
  - the products Arcosmos Starter and Arcosmos Pro;
  - their prices, by lookup key: `starter_monthly` ($19), `starter_yearly` ($190),
    `pro_monthly` ($49) and `pro_yearly` ($490);
  - the default billing portal configuration: switch between the four, one of each, with
    downgrades and shorter intervals at the period's end; cancel at the period's end.

  The pricing page has a monthly and yearly switch.
- **Prices are named by lookup key** (`plan_prices`: key, plan, interval, `offered`), not by
  id, so the same rows serve the sandbox and live mode. `offered` is false for a price sold by
  invoice, as an institution's would be.
- **The site's routes, `/billing`,** take the website's key alone, as the classroom's do, and
  are in no OpenAPI document or SDK (app label `billing`):
  - `GET /billing/offers` is what can be bought, at Stripe's prices, kept 10 minutes per
    isolate. It needs no session, so the pricing page stays in the page cache.
  - `GET /billing` is the signed-in account's plan and subscriptions.
  - `POST /billing/checkout` (`{ plan, interval }`) and `POST /billing/portal` return the
    address of Stripe's page. Only the account's owner may call them.
  - **Checkout** makes the account's one Stripe customer the first time (locked, with an
    idempotency key), and refuses a second subscription (409 `already_subscribed`), asking
    Stripe rather than the webhook's copy. It opens Stripe's page while holding the account's
    row, so an account being deleted can't be left with a page that still takes a payment.
  - It returns to `<AUTH_URL>/account?billing=success`, or `/pricing?billing=canceled`. Back
    on the account page, the card asks every 2 s, for up to a minute, until the plan changes.
- **Only the webhook changes a plan** (`POST /webhooks/stripe`, `webhook.ts`, no API key).
  - It checks Stripe's signature over the body as sent; without one, a 400.
  - Every event that names a customer syncs that customer (`syncCustomer` in `sync.ts`): lock
    the account's row, read its subscriptions from Stripe, store them, set the plan. So it never
    trusts an event's own copy, which can be older than one handled before it.
    `formal/models/billing-webhooks.tla.ts` checks that the stored state ends as Stripe's.
  - Handled events go into `stripe_events`, so a repeat does nothing. A failure is a 500,
    which Stripe retries for three days.
- **The plan** is the one with the most requests among those the account's subscriptions grant
  while `active`, `trialing` or `past_due` (`GRANTING`; Stripe is retrying a past-due
  payment). Otherwise it is Free, once the account has bought a plan. An account that never
  bought one keeps a plan given by hand. A price `plan_prices` doesn't know grants nothing.
- **A customer made in Stripe's dashboard**, as a university's invoiced subscription would be,
  is linked by its metadata, `arcosmos_account` (the account's id), the first time an event
  names it. An account keeps the first customer linked to it.
- **Disputes, refunds and early fraud warnings** are logged by the webhook, changing nothing.
- **Configuration:** the secrets `STRIPE_SECRET_KEY` (a restricted sandbox key) and
  `STRIPE_WEBHOOK_SECRET`, and `STRIPE_AUTOMATIC_TAX=true` only once Stripe Tax has a head
  office address and a registration (`wrangler.jsonc`'s comments).
  - Without the key, billing is off.
  - The restricted key needs write access to Customers, Checkout Sessions, the Customer portal
    and Subscriptions (deleting an account ends its plan), and read access to Prices.
- **Testing locally:**
  1. `stripe login` to the sandbox, then forward its events, which prints the webhook secret.
     The CLI (1.57 and later) wants the events named:

     ```sh
     stripe listen --forward-to localhost:8787/webhooks/stripe --events checkout.session.completed,customer.subscription.created,customer.subscription.updated,customer.subscription.deleted,customer.subscription.paused,customer.subscription.resumed,invoice.paid,invoice.payment_failed,charge.dispute.created,charge.refunded,radar.early_fraud_warning.created
     ```

     They are snapshot events, the webhook's kind; `--all-snapshot` works too, a sync for
     each.
  2. Both secrets go in `api/.dev.vars`; restart `pnpm dev`.
  3. Pay on `/pricing` with the test card 4242 4242 4242 4242.

  The suite stands a fake in for Stripe (`api/test/billing.ts`) and signs its events with a
  secret of its own.
- **Production needs** `pnpm ingest:prod migrate` (0028) before the API's next deploy: the
  account page reads `GET /billing`, which reads its tables, though no key is set there.
- **Not built yet:** an institution's invoiced price, alerts for the events a
  person must see, tax, terms for paying and refunds on `/terms`, the privacy policy's line on
  billing (before going live, saying too that Stripe keeps its records of a deleted account), and
  going live (ARC-5).

**Deleting an account** (`api/src/account/`, `db/migrations/0031`; ARC-25, built 2026-12-29). A
signed-in person deletes their own, at the foot of `/account` (`DeleteAccountCard.tsx`).

- **Its routes, `/account`,** are the website's alone, as `/billing` is: `GET /account/deletion` is
  what would go (keys, connected apps, classes, assignments, students) and what stands in the way,
  `POST /account/deletion` (`{ confirm }`) deletes. No customer's key or app's token reaches them.
- **It asks for** the account's email address, typed, and a sign-in within the last hour
  (`SIGNED_IN_WITHIN_MINUTES`), else a 403 `sign_in_again`.
- **An account Stripe still charges is refused** (409 `subscription_running`): its owner cancels in
  the billing portal first. One set to end with its period is ended at once (`cancelNow`: no
  credit, no refund), so no portal left open can resume it. That is the last step before the
  commit, and if Stripe refuses, nothing is deleted.
  - It asks Stripe, not the webhook's copy, and first closes any open checkout. If Stripe doesn't
    answer, nothing is deleted (503).
  - Stripe's customer isn't deleted: Stripe keeps its own payment records.
- **What goes** (`deleteRows`), in one transaction with the account's row locked: its keys and
  connections with their usage, the account with its classes and students' answers, pending
  sign-in codes, then the person, whose sessions on both hosts, sign-in methods, tokens and
  consents go with them. An app's registration stays, without the person's id.
- **A new table about a person or an account must cascade** from `accounts` or `auth_user`. The
  integration test puts a row in every such table, looks for what's left in the whole database,
  and fails for a foreign key that does neither.
- `formal/models/account-deletion.tla.ts` checks it against a checkout and the webhook at the same
  moment.
- **Known limits:**
  - A second Stripe customer made in the dashboard and never linked to the account doesn't stop
    a deletion.
  - No email confirms a deletion.
  - If the commit itself fails after the plan is ended, the account is kept without its plan.
- **Production needs** `pnpm ingest:prod migrate` (0031, the grants) before the API's deploy, and
  the API's before the frontend's.

**Growth** (`api/src/survey/`, `ingest/src/arcosmos_ingest/growth.py`, `db/migrations/0030`;
Linear ARC-10, built 2026-12-29): whether the marketing works.

- **`pnpm ingest:prod growth` is the weekly report:** accounts that signed up, made a key, called
  the API, called it in the last 7 days, and pay, as totals and by week. It prints what each
  counts (`DEFINITIONS`), and reads in a read-only transaction.
  - A call is a request in `api_usage_daily`, by a key or a connected app, whatever the answer.
    A revoked key's counts stay, so its account still counts.
  - Our own accounts are left out by `OWN_ACCOUNTS` in `ingest/.env.production`. This repo is
    public, so never name one in the code.
- **"How did you find Arcosmos?" is asked once,** under the first key an account makes
  (`components/api-keys/FoundQuestion.tsx`), and can be skipped.
  - It's asked after the key is made and shown, so it can't block or slow that. If anything
    fails, there's no question.
  - An answer or a skip is a row of `account_found_arcosmos`, which goes with the account. The
    first stands. Someone who leaves without either isn't asked at their second key.
  - Its routes, `GET` and `POST /survey/found`, are the website's alone, as billing's are, and in
    no OpenAPI document. `POST /api/v1/api-keys` knows nothing of it.
  - The answers are choices (`FOUND_IN` in its `schemas.ts`), so they can be counted, with a
    line to type for `other`. To add one, add it there and its label in `FoundQuestion.tsx`; no
    migration. Never give an id another meaning.

**Grants for the API's database role** (`db/migrations/0012`)

- Migrations run as an admin role. The API's role reads everything (`pg_read_all_data` on
  PlanetScale) and writes only what is granted to the group role `arcosmos_api_writer`.
- **A migration that adds a table the API writes, or a new kind of write, grants it in the same
  file:** `select grant_api_writes('insert, update', 'my_table');`. Without that, production
  fails with "permission denied" (42501) while local development, which connects as the owner,
  works.
- The group is created where the migrating role may create roles, as PlanetScale's default role
  may. A local owner usually may not, and then `grant_api_writes` does nothing.
- The API's PlanetScale role joins the group once, by hand:
  `grant arcosmos_api_writer to "pscale_api_<id>";`.

**Accounts and sign-in** (`api/src/auth.ts`, `v1/session.ts`; `db/migrations/0011`)

- **Sign-in is Better Auth with Google and GitHub, running in the API Worker.** People sign in on
  the website, not the API:
  - The site relays its `/auth/*` requests unchanged over the `API` binding
    (`frontend/src/routes/auth/$.ts`), so the session cookie and the OAuth callbacks
    (`<site>/auth/callback/<provider>`) belong to the site.
  - The API answers `/auth/*` only for the origin in `AUTH_URL`: `https://arcosmos.space`, or
    `http://localhost:3000` from `api/.dev.vars`, and for the labs' beside it (`labsOrigin`:
    `labs.` before its host), which signs people in on its own (Classroom, below). Requests
    naming any other origin, the API's own included, are a 404.
  - Sign-in traffic is limited per visitor address on its own binding, `RL_SIGN_IN` (60 per
    10 s). Better Auth's own limiter is off: it counts in memory, and each request builds a new
    instance.
- **Better Auth's routes the site doesn't use are 404s** (`UNUSED_PATHS` in `auth.ts`): changing
  a user, linking accounts, passwords, reading a provider's token. Using one means taking it off
  that list.
- **Where sign-in goes on to** (`?redirect=`) is read by `ownPath` (`frontend/src/lib/sign-in.ts`),
  which keeps it on this site. Read any other address a link can carry the same way.
- **Each request builds its own Better Auth instance** around its own connection on
  `HYPERDRIVE_FRESH`, since a Workers connection belongs to its request. Schema validation is
  off, or every request would introspect the database.
- **Its tables are `auth_user`, `auth_session`, `auth_account` and `auth_verification`**, in
  snake_case (`auth.ts` maps Better Auth's field names). An `auth_account` row is a sign-in
  method. OAuth tokens are stored encrypted.
- **An account (`accounts`, `account_members`) is what owns keys.** Each user gets a personal
  account (`personal_user_id`), with themselves as `owner`, when they first sign in. If that
  fails, it is made the first time it is needed (`personalAccount` is idempotent). Team
  accounts come later.
- **The browser reads the session itself.** It uses Better Auth's client
  (`frontend/src/lib/auth-client.ts`, `useSession`), and the header's account menu shows it
  once the page has loaded. Server functions read the cookie instead (`server/session.ts`):
  `__Secure-arcosmos.session_token`, or `arcosmos.session_token` over http.
- **The API's check never extends a session.** It calls `getSession` with refresh disabled;
  only the browser's own `/auth/*` requests can carry a renewed cookie back.
- **Configuration** needs `nodejs_compat`, which Better Auth requires. Secrets go in
  `api/.dev.vars` locally, or `wrangler secret put` when deployed:
  - `BETTER_AUTH_SECRET`;
  - `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`;
  - `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`.

  A provider missing either of its secrets is left out. Without `BETTER_AUTH_SECRET`, `/auth/*`
  and the session routes answer 503.

Responses are `{ data, metadata }`. Errors are `{ error: { code, message, details? } }`, and each
error declares its exact `details`. A 300 `ambiguous_identifier` lists the candidates.

The API opens two PostgreSQL clients per request, each only when first used (`db.ts`):

- `c.var.db()` serves catalog reads. It uses `env.HYPERDRIVE`, a cached Hyperdrive config.
- `c.var.dbFresh()` serves keys, usage counts and anything else that must be current. It
  uses `env.HYPERDRIVE_FRESH`, which has caching disabled. It never falls back to the cached
  binding: through the cache, a revoked key would keep working for about a minute.
- Both fall back to `DATABASE_URL` from `api/.dev.vars`, which locally is the database
  `pnpm ingest` loads.

**The API Worker runs in AWS us-east-1, not near the visitor** (`"placement": { "region":
"aws:us-east-1" }` in `api/wrangler.jsonc`, decided by the user on 2026-12-06). Cloudflare
runs it in its data center nearest that region, beside PlanetScale and the Gaia tiles' bucket
(`arcosmos-dev`, location ENAM). The site's Worker and its page cache stay near the visitor.

- **Why:** a stored object's lookup waits on PostgreSQL about four times in a row (resolve,
  the object's four reads, its records, its catalogs). Measured on production on 2026-12-06:
  - 28 ms per round trip from the central US;
  - the database's own work about 1.5 ms warm, and 26 ms cold, for about 41 pages read from
    network storage.

  Running near the visitor, every one of those waits crossed the distance. Placed, a request
  crosses once.
- **Placement applies to the fetch handler only,** not to RPC methods. The site calls the API
  with `env.API.fetch` (`apiFetch`), so its calls are placed. Keep it that way, or place the
  methods' work some other way.
- **What moves with it:**
  - the response cache, which now lives in one place, so the database fills it once per
    data change instead of once per location;
  - the rate limits' per-location counts;
  - what each isolate keeps (the site's key, Gaia footers and rows).

  A cache hit for an external client far from Virginia pays the trip there. The site
  mostly doesn't, because its page cache answers first.
- **To check it's in effect:** a placed response carries `cf-placement` (`remote-IAD` when
  forwarded, `local-…` otherwise; Cloudflare may drop the header later). Compare `double2`
  (duration) by `blob4` in the requests dataset with the days before 2026-12-06.

**The R2 bucket is the real one in development** (`"remote": true` on `CATALOGS` in
`wrangler.jsonc`): the Gaia tiles are 205 GB and exist only there. `wrangler dev` needs
`wrangler login` for it. The API only reads the bucket. The tests don't use it
(`remoteBindings: false` in `vitest.config.ts`).

**Response cache** (`cache.ts`): a 200 answer to a GET on a data route is kept in the Cache API
(`caches.default`) for 7 days, so a repeated read skips PostgreSQL.

- It runs after authentication, rate limits and quotas, so a hit is still checked, counted and
  recorded as its caller's request. Account routes, POSTs and errors are never cached, and no
  data route's body may depend on the caller.
- A hit for the site, whose key an isolate keeps (`FirstPartyKeys`), touches no database at
  all. A customer's hit still costs its key lookup, and its usage count after the response.
- Only the body and its Content-Type are stored. CORS and the quota headers are set per request,
  hit or not. `X-Cache` says `HIT` or `MISS`; `generated_at` on a hit is when it was cached.
- The key is the path and the query, parameters sorted, under a version: the deployed Worker's
  (`CF_VERSION_METADATA`), and when served data last changed. That is the newest `finished_at`
  of `ingestion_runs` (not `skipped`) or `applied_at` of `schema_migrations`, read through
  `c.var.db()` at most once a minute per isolate.
- **An ingest that changes what the API serves does it inside `releases.publishing(conn, run_id)`,**
  which writes the run's `finished_at` in the same transaction. So a process killed after
  publishing still retires the old answers. A run still `running` may therefore have a
  `finished_at`: when it last published. Both times are `clock_timestamp()`, the end of the
  change; `now()` is when its transaction began, which for a slow one is already past the 5
  minutes below.
- So a deploy, an ingest, an identity sync or a migration retires every entry by itself. For 5
  minutes after a change nothing is cached, while Hyperdrive's cache may still answer from
  before it. `pnpm ingest sky-index` alone records no run, so it isn't noticed until the next.
- The cache is per Cloudflare location (the placed one, above), and works only on a Custom
  Domain, not workers.dev.
  Cloudflare doesn't document it for a Worker called over a service binding, as the website
  calls this one, but it works: production showed the site's repeated requests as hits on
  2026-11-20. The hit rate is `blob4` of the requests dataset (`GROUP BY blob4`).

`/internal/gaia/*` are prototype benchmark routes, enabled only when `INTERNAL_TOKEN` is set
and sent as `X-Internal-Token` (compared in constant time).

**API conventions**, set by the routes above:

- **Routes under `/objects/{identifier}/`** resolve the target with `resolveObject`. They return a
  list in `data`. Their metadata carries `resolution`, `target` and `catalogs`
  (`targetMetadata` in `schemas.ts`).
- **Paged lists** take `limit` and an opaque `cursor`, and return `metadata.page`
  (`{ limit, total, next_cursor }`). Pages are keyset pagination over a fixed total order, with a
  unique tie-breaker, never OFFSET. A cursor encodes the query it belongs to, and a mismatch is a
  400.
- **Physical quantities in query parameters** are strings with a unit, such as `10 ly` or `3 pc`,
  parsed by `api/src/v1/quantities.ts`, with units from `@arcosmos/astronomy`. A bare number is rejected. Metadata echoes the parsed value
  and its value in the canonical unit. The exception is celestial coordinates (`ra`, `dec`), which
  are ICRS decimal degrees, as in VO Cone Search.
- **Batch routes** answer 200 with a status for each item, so one bad item doesn't fail the list.
- **Shared parameters** come from `router.ts`.
  - `cursorParam()`: a blank cursor is a 400, not the first page.
  - `hasPlanetsParam()`: only `true` is accepted. Leaving it out means every star, so `false` would be
    ambiguous.
- **Unknown query parameters are a 400**, so a typo isn't silently ignored. Declare routes with
  `apiRoute()` from `router.ts`, not `createRoute()`. It adds the check as route middleware,
  leaving query schemas and RPC types as they are.
- **Values the API computes rather than reads from a catalog** are documented as derived in the
  schema, along with the method, and carry propagated uncertainties.
- **Regexes in schemas carry no flags.** The OpenAPI document copies the pattern, and JSON Schema
  has no flags.
- **Every catalog a response draws on** goes into `metadata.catalogs` (`catalogInfo`), so its
  license and citation reach the client.
- **Every route documents the common errors** by spreading `commonErrors` from `schemas.ts`:
  - 401, either `api_key_required` or `invalid_api_key`;
  - 429 `rate_limited` or `quota_exceeded`, with `Retry-After` (the account routes use
    `signedInErrors`, whose 429 is `rate_limited` alone);
  - 500 and 503.
- **A check on who may call a route** goes in `apiRoute(config, ...middleware)`. That
  middleware runs before validation, as `POST /api-keys` does with its first-party check.

**v1 is stable.** Its compatibility policy is the Versioning part of the OpenAPI description
(`VERSIONING` in `api/src/v1/index.ts`), and binds every change under `/api/v1`. CI holds changes to
it (The contract check, below):

- **Only additions:** routes, optional parameters, response fields, error codes, and values of
  open enums.
- **Never, within v1:**
  - remove or rename a route, parameter or field;
  - change a field's type, unit or meaning;
  - make a parameter required;
  - add a value to a closed enum.

  Those wait for `/api/v2`, and v1 then keeps answering for at least 12 months.
- **Open enums** (`openEnum()` in `open-enums.ts`) are response values whose set grows with the
  catalogs or the API's methods: a derived value's `method`, a canonical type, how a name matched.
  - The OpenAPI document writes each as its listed values or any other string, so a generated
    client accepts a value added later. Its TypeScript type stays the listed values.
  - A plain `z.enum` is right for a set its meaning fixes (`limit`, upper or lower), for an echo
    of a request parameter, and for every request parameter.
  - A literal (a unit, a `kind` discriminator, an error `code`, `api_version`) is closed. A set
    that starts with one value but may grow, as `chosen_by` does, is an `openEnum` from the start.
  - The contract test (`open enums` in `test/contract/openapi.test.ts`) lists the closed enums in
    responses, so a new one fails until it is decided.
- **Object ids are permanent.** Nothing deletes an `astronomical_objects` row, and a merged object's
  id resolves to the object it merged into (`merged_from`). The policy tells clients to store ids,
  not names.

**The MCP server** (`api/src/mcp/`, built 2026-12-11 as phase 1 of the Claude Doc
[Arcosmos MCP server: the plan](https://claude.ai/artifact/DGHBq9mKnsgT5A67hvYY3b), on the
recommendations the user accepted) serves the API's data as tools for MCP clients (Claude Code,
Claude Desktop, other agents) at `https://api.arcosmos.space/mcp`.

- **It lives in the API Worker** (`app.all('/mcp')` in `api/src/index.ts`), on the official
  TypeScript SDK (`@modelcontextprotocol/server` 2.x, MCP revision 2026-07-28), statelessly: one
  handler per isolate, a server built per request, JSON answers. No Durable Objects. Clients of the
  2025 revisions are served too (the SDK's stateless fallback, answering as an event stream).
- **A key, or a sign-in:** a client sends an API key as for the API (`Authorization: Bearer
  <key>`), or signs in with OAuth (below) and sends its access token, a JWT. `/mcp` tells them
  apart by shape (`JWT_SHAPE` in `server.ts`): a key is only checked to be there and well formed,
  a token is verified there. With neither, a 401 whose `WWW-Authenticate` names the protected
  resource metadata and the scope (`mcpChallenge` in `auth.ts`). No anonymous access. A request
  with an `Origin` header (a browser's) is a 403.
  - Claude's custom connectors can send an API key as a bearer token (sign-in method "API
    key", sent as "Authorization: Bearer"), and the user's key worked that way in claude.ai on
    2026-12-11.
  - VS Code with Copilot read a project's `.mcp.json` and worked on 2026-12-11, once fully
    quit and started again: it reads `${ARCOSMOS_API_KEY}` at start, and keeps running after
    its windows close. The guide says so.
- **OAuth** (phase 3, built 2026-12-11 on the user's decision that a sign-in makes a key;
  `api/src/oauth.ts`, `db/migrations/0023`): Better Auth's OAuth 2.1 provider, through its
  `mcp`, `cimd` and `jwt` plugins (1.7.25, pinned with `better-auth`), so a client such as
  claude.ai, ChatGPT, VS Code or Claude Code connects with only the address.
  - **Discovery.** The API serves the protected resource metadata (RFC 9728) at
    `/.well-known/oauth-protected-resource/mcp`. The authorization server is the site's
    `/auth` (issuer `https://arcosmos.space/auth`), its metadata (RFC 8414) at the site's
    `/.well-known/oauth-authorization-server/auth`, relayed to the API like `/auth/*`
    (`frontend/src/server/auth-relay.ts`). PKCE (S256), resource indicators (RFC 8707) and the
    `iss` response parameter (RFC 9207).
  - **Registration** by Client ID Metadata Document (a URL as the client id, which MCP's
    2026-07-28 revision prefers; fetched with no redirects and a 5 s limit), or dynamically
    (RFC 7591, unauthenticated, as most clients still register). Registering grants nothing. A
    loopback or custom-scheme redirect makes a client native
    (`clientRegistrationDefaultApplicationType: 'infer'`); a web client must use https.
  - **Scopes:** `data:read`, the one `/mcp` needs, and `offline_access`. No OpenID Connect: the
    client learns only the user's id (`sub`). Access tokens last an hour, refresh tokens 30
    days from their last use, both stored hashed.
  - **Each grant is a connection, stored as a key** (`api_keys.oauth_client_id`), one per
    account and client (`api_keys_one_connection`), made at the first code exchange
    (`connectionForCode`). The access token names it in its `arcosmos_connection` claim. A refresh
    never makes one, so a revoked connection's refresh fails with `invalid_grant`.
  - **A revocation wins over what is in flight** (2026-12-29, `formal/models/connection.tla.ts`,
    `test/unit/oauth-revoke.test.ts`). The provider reads a code or a token, asks us for the
    connection, then writes the refresh token, each a statement of its own. So:
    - a code exchange makes a connection only while the person's consent stands, holding the
      account's row, which revoking takes first too (`revokeKey`);
    - a refresh token works only if it is no older than that consent. One written just after
      its connection was revoked stays in the table, and never works again.
  - **At /mcp** (`withAccessToken` in `auth.ts`): the token's signature, issuer, audience
    (`MCP_URL`), `azp` and scope are checked, against signing keys read in process (a Worker
    can't fetch its own zone) and kept per isolate for 5 minutes (`SIGNING_KEYS`). A token
    naming a key we don't have makes the library read them again, at most once in 30 seconds
    per isolate, so a rotated key is known within that (`signing-keys.test.ts`). The
    connection must be unrevoked (one query), else a 401 `invalid_token`. Tool calls then act
    as that key (`actAs` in `keys.ts`), without the token, so rate limits, the quota, usage, the
    requests dataset and the cache treat them as a key's.
  - **Connections in the API** (additions, so v1-compatible): `connection` (`{ client_id }` or
    null) on `ApiKey` and on the account's usage by key. They don't count toward
    `max_active_keys` or `active_keys`. Revoking one (`DELETE /api-keys/{id}`) also deletes its
    tokens, codes not yet exchanged and the consent, so connecting again asks again. Those name the person and the app,
    not the connection, so it is one transaction, and revoking one already revoked deletes
    nothing: they'd be the next connection's.
  - **Locked down:** the provider's endpoints for managing clients, consents and resources, and
    userinfo and end-session, are off (`OAUTH_DISABLED_PATHS`, 404), and `clientPrivileges` and
    `resourcePrivileges` refuse everyone. By default any signed-in person could create and edit
    clients.
  - **The site's pages** (`routes/connect.tsx`, `routes/sign-in.tsx`, `routes/oauth/`,
    `lib/oauth-request.ts`). The API sends the browser to `/oauth/sign-in` or `/oauth/consent`
    with the request signed (`sig`, `exp`, one `ba_param` per signed parameter), and those
    move it to `/sign-in?oauth=…` or `/connect?oauth=…` as one opaque parameter, which the
    pages send back as `oauth_query`.
    - **Never spread a signed request over a page's query.** The router rewrites a query to
      its canonical form on load (on the server as a redirect), reading values as JSON and
      writing a repeated key as a JSON array, which breaks the signature.
      `oauth-request.test.ts` holds this, through the router's own functions
      (`lib/search-params.ts`).
    - Sign-in sends the request with the social sign-in (`fetchOptions.body`), and the
      provider carries on to consent after the provider's callback. Someone already signed in
      continues to the authorization endpoint again (`authorizeAgain`).
    - `/connect` shows the app's name (`/auth/oauth2/public-client`), who publishes it (a URL
      client id's host, else that it registered itself), where it sends the person back, and
      the scopes in words. Allow and Don't allow POST `/auth/oauth2/consent`.
    - `/api-keys` lists connections under Connected apps, each with Disconnect.
  - **Configuration:** on where `MCP_URL` is set (`wrangler.jsonc`:
    `https://api.arcosmos.space/mcp`, the tokens' audience). Locally the same, unless
    `api/.dev.vars` sets `MCP_URL=http://localhost:8787/mcp`; the pages work either way.
  - **Signing keys** (`auth_jwks`) are made on first use, encrypted with `BETTER_AUTH_SECRET`.
    Rotating that secret leaves them unreadable, and issuing tokens fails (500) until
    `delete from auth_jwks`. Access tokens signed before then are refused, and clients refresh.
    Locally, the test suite and the dev server share the database but not the secret, so
    `oauth.test.ts` clears the keys before and after it runs.
  - **Token requests from a client's servers** (claude.ai's, ChatGPT's) count against
    `RL_SIGN_IN` per address, 60 per 10 s, shared by all of that client's users: about one
    refresh an hour each.
  - **Checked on 2026-12-11:** `test/integration/oauth.test.ts` runs the whole flow. In
    headless Chrome against the dev servers, a registered client went from signed out to
    sign-in, signed in to `/connect`, and with Allow back to the client with a code; it
    exchanged the code, called a tool, showed under Connected apps, and was refused once
    disconnected. Untested here: the continuation through a real GitHub or Google sign-in,
    which is the provider's.
  - **Deployed on 2026-12-11** (c184ac2). Claude Code's VS Code extension then connected in
    production by address alone, signed in through `/connect`, and showed under Connected
    apps.
- **Each tool call is a request to the API's own routes** (`Api` in `call.ts`): `app.fetch` in the
  same Worker, with the caller's Authorization header. So the key is checked there, and a tool call
  is rate limited, counted toward the quota, cached and recorded exactly as the route called
  directly. An unknown or revoked key is refused at the first tool call, as a tool error.
  - A first-party client's `X-Arcosmos-Visitor` and `X-Arcosmos-App` go along with the key
    (`FORWARDED_HEADERS`, 2026-12-11), so its tool calls are limited per visitor and labelled
    by app as its direct calls are. From any other key the routes ignore them, as they would
    sent directly. The load test's `mcp` mix relies on this.
- **The ten tools** (`tools.ts`), each one route, two of them choosing between an object's route
  and a point's: `resolve_names`, `get_object`, `get_system`, `search_exoplanets`,
  `search_stars`, `stars_near`, `distance_between`, `cone_search`, `cross_match`,
  `get_catalog_record`. All read-only. Lists default to 20 rows, at most 100.
- **Answers are summaries** (`compact.ts`) unless a call asks for `detail: "full"`, the route's
  answer as sent. A summary drops reference URLs, catalog rows and repeated releases, and keeps one
  value of each quantity: by the lookup's catalog order (SIMBAD, the archive, CNS5, JMDC, GCNS,
  then the rest), ESA's preferred model value first, then one with an uncertainty. `others`
  counts the values left out, and `get_object`'s `quantities` gives every value of those
  quantities. Nothing is rounded, and every answer lists its catalogs with license and citation.
  - Measured locally on 2026-12-11: Proxima Centauri 11.5 KB against 35 KB in full, Betelgeuse
    4.3 against 18, TRAPPIST-1's system 22 against 48, 20 exoplanets within 50 ly 31 against 83.
    The tool list is about 20 KB. An answer over 150 KB (`MAX_TEXT`) is refused with a
    suggestion to ask for less.
- **Tools follow v1's policy:** a tool or parameter may be added, never removed, renamed or given
  another meaning, and a summary may gain fields, never lose them. A tool's parameters take its
  route's names (or a named rename); `test/contract/mcp.test.ts` holds each to the OpenAPI document.
- **The requests dataset names the tool:** `blob7` is `mcp:<tool>` for a tool's call to a route,
  empty otherwise (`markVia` in `usage.ts`, keyed by the request object, so no header can claim
  it). Listing tools reaches no route and records nothing.
- **Tests:** `test/mcp.ts` sends 2026-07-28 requests (`callTool`); `test/unit/mcp-compact.test.ts`,
  `test/contract/mcp.test.ts`, and `test/integration/mcp.test.ts`, which holds each tool's answer
  to its route called directly. `test/integration/oauth.test.ts` signs in as a client would.
- **Deployed on 2026-12-11** (7e3eaab). The user's first calls through a client, with a key,
  worked in production.
- **The guide** is `/docs/guides/mcp` (Guides, under Search engines): signing in or using a
  key, connecting Claude Code, a project's `.mcp.json` and claude.ai's custom connectors, and
  the tools. It and the forwarded headers were deployed on 2026-12-11 (0d87aed); signing in
  went into it with OAuth.
- **Its listing in the MCP Registry is `api/server.json`** (phase 2, 2026-12-11), as
  `space.arcosmos/arcosmos`: the remote endpoint, and the key as an optional `Authorization`
  header (`Bearer {api_key}`, a secret), since a client may sign in instead. It validates
  against the registry's 2025-12-11 schema.
  - Its version is the server's (`SERVER_INFO` in `server.ts`), which `test/contract/mcp.test.ts`
    holds. When the tools change, raise both and deploy: the registry never
    takes a version twice.
  - **A deploy of the API publishes it** when the registry lacks its version
    (`scripts/after-api-deploy.mjs`; The contract check). That needs `api/.env.mcp`, which git
    ignores: `MCP_PUBLISHER` and `MCP_PRIVATE_KEY_FILE`, the paths of the program and the key.
    So the key stays off GitHub, and the listing never comes before the API it describes.
  - **Publishing** proves the `space.arcosmos` namespace by DNS: an Ed25519 key pair, its
    public half in a TXT record on `arcosmos.space` (`v=MCPv1; k=ed25519; p=<key>`), then
    `mcp-publisher login dns --domain arcosmos.space --private-key-file <hex file>`,
    `mcp-publisher validate` and `mcp-publisher publish`, run in `api/`. The private key
    stays out of the repo, in a file on the user's machine, so it never goes on a command
    line.
  - **Published on 2026-12-12** as version 1.0.0 (`mcp-publisher` 1.8.26), and listed as
    active. The TXT record stays: each publish proves the namespace again. Version 1.1.0
    (`search_exoplanets`' `host_distance`) followed on 2026-12-30.
- **Not yet:** the production load test's `mcp` mix, the plan's fixed
  set of questions through clients, signing in from claude.ai, ChatGPT and VS Code with
  Copilot, pruning registered clients nobody uses (unauthenticated registration adds rows,
  bounded only by `RL_SIGN_IN`), and structured output (`outputSchema`). No local stdio
  package is planned.

**Every public route is declared with Zod OpenAPI.** Each route is a `createRoute` (with
`@hono/zod-openapi`). It is chained either onto `routes` in `api/src/v1/index.ts`, or onto a
resource module's router (`createRouter()` in `router.ts`) that `index.ts` mounts with `.route()`.
Its shapes are Zod schemas: shared ones in `api/src/v1/schemas.ts`, a single route's own ones beside
it. From that one definition come:

- request validation, which returns 400 `invalid_request`;
- the OpenAPI document at `/api/v1/openapi.json`;
- the Scalar reference at `/api/v1/docs`;
- the RPC types the frontend uses.

The TypeScript types come from the schemas (`z.infer`), not separate interfaces. Responses aren't
validated at runtime; the compiler checks each handler's return value against its schema.

On a schema registered with `.openapi('Name')`, use `orNull()` instead of `.nullable()`. Otherwise
the shared component allows null wherever it is used.

**The frontend calls the API through Hono RPC.** Server functions in `frontend/src/server/` call
`api(app)` (`hc<AppType>`) and relay the result; the browser never calls the API directly.

- The exception is the interactive API reference at `/docs/api/interactive`
  (`frontend/src/routes/docs/api/`). Scalar renders it in the browser only, loaded lazily so it
  stays out of the server bundle. A server route (`openapi[.]json.ts`, reading
  `server/openapi.ts`) relays the OpenAPI document with its `servers` made absolute, so code
  samples and "Try it" requests go to the API itself. Those requests need the reader's own key, as the document's
  security requirement tells Scalar. `/api/v1/*` allows any origin (CORS) for that, and for
  external browser clients.
- The other exception is sign-in: the browser calls the site's `/auth/*`, which the site relays
  to the API Worker's Better Auth (see Accounts and sign-in).

- The site is a first-party client. `api(app)` sends the site's key, which is the secret
  `ARCOSMOS_API_KEY`:
  - locally, from `frontend/.dev.vars`;
  - when deployed, set with `wrangler secret put ARCOSMOS_API_KEY`.
- With each call, `api(app)` also sends the visitor's `cf-connecting-ip`, and the app label
  (`lookup`, `system`, `resolve`, `milky-way`, `sizes`, `hr`, `habitable-zone`, `constellations`,
  `classroom`, `api-keys`, `account`, `billing`, `lists` for the star lists, `sitemap` for
  the sitemap's object pages, `scale` for the scale-of-the-universe prototype, and `kepler`,
  `magnitudes` and `planets` for the draft labs' instruments, and `home` for the home page's
  request box).
- Requests travel over the `API` service binding (`apiFetch` in `server/api.ts`), never a
  plain `fetch` to the API's URL. A Worker can't fetch another Worker on the same
  workers.dev subdomain or zone: it gets error 1042. `API_URL` is only the public address
  that curl examples and the reference's servers ("Try it") show: `https://api.arcosmos.space`
  in `wrangler.jsonc`, and `http://localhost:8787` from `frontend/.dev.vars` locally.
- Locally, `pnpm dev` connects the binding to the API's `wrangler dev` session through a dev
  registry, `.wrangler/dev-registry` at the repo root.
  - Both dev scripts name it in `CLOUDFLARE_DEV_REGISTRY_PATH`. Wrangler and the Vite plugin
    otherwise each use a different default registry, and the binding answers "Worker "api"
    not found" as plain text.
  - `shellEmulator` in `pnpm-workspace.yaml` makes the `VAR=value` syntax work on Windows.
  - Plain `wrangler dev` or `vp dev` skips the setting, so start them with the package
    scripts.
  - A session that doesn't shut down cleanly leaves its entries behind. A new server won't
    replace them until they are 90 s old, and until then the binding answers "Network
    connection lost". So the root `pnpm dev` deletes the registry before it starts. A live
    server writes its entry back within 10 s.
  - **Never start a second `pnpm dev` while one runs** (check ports 3000 and 8787 first). It
    deletes the first session's entries, and if it registers its own before the first's
    heartbeat runs, the first session stops registering for good (miniflare's
    `registerWorker`): once the second is stopped, the first's site answers that it couldn't
    reach the API until it is restarted. That happened on 2026-12-21.

- **`vp build` refuses `server/api.ts` in the browser's build** (import protection: it is
  `server-only`). `pnpm dev` doesn't check this, so run `vp build` after changing what a module
  under `server/` exports or imports.
  - The compiler strips each server function's handler from the browser's build, then removes
    what nothing else uses. So a module a route imports should export only server functions
    and types.
  - Helpers that call the API and are shared between modules go in a module of their own,
    which only server functions call: `object-keys.ts`, `system-answer.ts`, `openapi.ts`.
  - Don't derive a top-level type from a function that calls the API
    (`type Answer = Awaited<ReturnType<typeof fetchX>>`) in the module that calls it, nor
    import a value only for such a type. The dead-code pass counts that `typeof` as a use and
    keeps the function, and `./api` with it. Export the type from the helper's module and
    `import type` it.
  - 8bd873f broke the build this way (`sizes.ts`, `system.ts`), fixed the same day.
- `AppType` comes from declarations the API emits to `api/dist/types` (the `api/rpc` package
  export), not from its source.
- `pnpm dev` keeps those declarations current. Otherwise run `pnpm --filter api build:types`
  before type-checking the frontend.
- Both packages take `hono` from the workspace catalog, because client and server must run the
  same Hono version. They take `apache-arrow` from it too: the API writes `GET /stars/all`, the
  H–R diagram reads it.

**The page cache** (`server/page-cache.ts`, built 2026-12-06): the site keeps the pages it
renders for visitors who aren't signed in, in the Cache API, for 10 minutes per Cloudflare
location (`PAGE_TTL_SECONDS`). A crowd on a shared link then costs one render per location
every 10 minutes, and neither the API nor the database sees it. `X-Page-Cache` says `HIT`,
`MISS` or `BYPASS`.

- **The Worker's entry is `src/server.ts`** (wrangler.jsonc's `main`): TanStack Start's own
  handler, built as its default entry builds it, wrapped in `withPageCache`. It is off under
  `vp dev`, where code changes under a running server; `vp build` then `vp preview` runs it
  locally.
- **What is kept:** a GET's HTML page answered 200, or a 301 or 308, setting no cookie. Never
  a server function's call (`/_serverFn`), `/auth/*`, or what isn't HTML (the arrow relays,
  the sitemap). A request with a session cookie neither reads nor fills it.
- **What keeps a page out** (`markUncacheable`):
  - a render that read the session (`sessionCookie()`), as `/account` does;
  - a render during which an API call was refused or failed: a 401, 403, 408, 429 or 5xx, or
    no answer (`apiFetch`). The apps show an API error on a page that is still a 200, and it
    mustn't be served to everyone. A 300, 400, 404 or 422 is the data's answer, so a page
    showing it is kept.
  - It works because every page's loaders finish before it renders. A page that defers data
    would make its later calls outside what the render watches.
- **The render's state is on the global object** (`Symbol.for`), not in the module: the build
  puts one copy of `page-cache.ts` in the entry and another in the chunk the server functions
  share. With a module-level store, `/account` was kept, its mark landing in the copy nobody
  watched.
- **The key** is the page's URL under the deployed version (`CF_VERSION_METADATA`), so a
  deploy never serves a page whose scripts it no longer has. Query strings are kept as sent.
- **Pages may lag the API by up to 10 minutes,** after an ingest too.
- Checked with `vp preview` on 2026-12-06: pages, redirects and the star lists were kept and
  served as hits; `/account` and a signed-in visitor's requests weren't; pages showing the
  API's 429 weren't.

**Security headers** (2026-12-29). Every answer refuses framing, sniffing and, over https, plain
http (HSTS, a year, for that host alone: no `includeSubDomains`, no preload).

- **The site's** are set by `withSecurityHeaders` (`server/security-headers.ts`), around
  everything the Worker's entry answers on both hosts: pages, redirects, errors, page-cache
  hits, relayed answers. Files served without the Worker take theirs from `public/_headers`.
- **Scripts run by nonce.** A page's Content-Security-Policy allows the site's own files and the
  inline scripts carrying its response's nonce, which the router writes (`ssr.nonce` in
  `router.tsx`). The page cache puts a new one in each hit. So never add an inline script by
  hand, an `onclick` attribute or `eval`: it won't run. JSON-LD isn't a script and needs no
  nonce.
- **Inline styles are allowed:** React writes style attributes, which no nonce covers, and Radix
  and Scalar add `<style>` elements.
- **A page that loads from a new host** needs it in `pagePolicy`: so far Google Fonts, the
  octree, the API's address (Scalar's requests) and Google's and GitHub's profile pictures. The
  list is for every page, since a page reached by a link keeps the policy the visit began with.
- **The policy is on in development too,** so what it stops shows in the browser's console.
  Scalar logs one: Zod asks whether `eval` works, is told no, and goes on without it.
- **Server functions take calls only from their own origin.** That is TanStack Start's default
  while there is no `src/start.ts`: one added later must include its CSRF middleware. The
  cookies' SameSite=Lax isn't enough, since the site and the labs' host count as the same site.
- **Cloudflare adds a bot-detection script to each page.** It reads the nonce from the policy's
  header and puts it on that script, so the policy allows it. Web Analytics' script is added the
  same way (The privacy policy, under Operations).
- **No Cross-Origin-Opener-Policy:** an app may open `/connect` in a window of its own.
- **The API's** come from `securityHeaders` (`api/src/security-headers.ts`), first in
  `api/src/index.ts`: a policy that loads nothing. `/api/v1/docs` sets its own, and loads
  Scalar from the CDN only if it matches `SCALAR_INTEGRITY`, so a new version needs a new hash.

**The home page's request box** (`#try`, `components/home/TryIt.tsx`, built 2026-12-29) lets a
visitor with no account send `GET /objects/{name}` and read the answer. The hero's button leads
to it.

- **The site's key sends it** (`sendRequest` in `server/try-request.ts`, label `home`), under the
  limits each visitor already has. It relays the status and the body as text, so the box shows
  every answer as the API gave it: a 404 with its suggestions, a 300 with its candidates (each a
  button that asks by id), a 429. `outcome.ts` reads them. Nothing answering is a message with
  no status.
- **The page never asks the API as it renders,** so it stays in the page cache and is up when the
  API isn't. Before a request the box shows part of a real answer kept in `example-answer.ts`,
  labelled as a shortened example. It leaves out object ids, which weren't checked against
  production.
- **The answer is `JsonTree`** (`components/docs/`): the lines `JSON.stringify` writes, folded as
  an editor folds them, only those shown being drawn. A star's answer runs to 1,500 lines, most of
  them its other names, so it opens on its measurements, one to a line (`openAtFirst` in
  `json-rows.ts`). It colors JSON itself, in Shiki's Dark+ colors (a test holds them to it), so
  the home page doesn't load Shiki.
- Before the page hydrates, its form opens the object's page.
- Only the last request sent is shown (`formal/models/home-request.tla.ts`).

**Search engines** (begun 2026-12-05; the plan and its tracker are the Claude Doc
[Arcosmos SEO audit](https://claude.ai/artifact/5ftxsXKBMLxHuTnBpKdbUq)). The free apps are
meant to bring visitors from search, so every public page is built to be found:

- **Every page's head comes from `pageHead`** (`frontend/src/lib/site.ts`): title,
  description, Open Graph, and a canonical link on `https://arcosmos.space` (`siteUrl`),
  whatever address served it, or for a labs' page on `https://labs.arcosmos.space`. Give a leaf route its own canonical, never the root: TanStack's
  head dedupes meta tags by name, but not links.
- **Arcosmos is always described in the same words** (2026-12-12, after the user found that
  Google's AI overview didn't know the name): "one API for astronomical data"
  (`SITE_SUMMARY` in `lib/site.ts`). Search engines and AI answers learn what a name means
  from the sentences it keeps appearing in, so it is used, not a synonym, in:
  - the home page's heading ("Arcosmos: One API for Astronomical Data", the name in hidden
    text) and title;
  - the about page's first sentence;
  - the footer, on every page;
  - the structured data and `/llms.txt`.

  The rest of it:
  - **The organization** is described in full on the home and about pages
    (`organization()` in `lib/structured-data.ts`): Arcosmos, run by Arcvos LLC, with its
    pages elsewhere as `sameAs` (`SAME_AS`: the GitHub repo, npm, PyPI). Add a profile there
    once it exists and links back. The home page and the API reference also describe the
    API as a `WebAPI`.
  - **`/llms.txt`** (`lib/llms-txt.ts`, the llmstxt.org format) sums Arcosmos up for AI
    assistants and agents, built from the guides, apps and sources lists. Google says it
    doesn't read it.
  - **Most of what makes Google know a name is off the site:** Search Console and Bing
    Webmaster Tools, profiles that use the same words and link back, and other sites
    mentioning it.
- **Every page previews with an image** (2026-12-05, `lib/share-images.ts`, in
  `public/share/`): a large card, 1200 × 630, with alt text.
  - An app's pages, results included, take the app's (`appImage`, through `appHead`), and a
    lab's take its instrument's. The star lists have their own; every other page takes the
    site's, the home page's hero. The Milky Way map has none yet, so it takes the
    site's.
  - `node frontend/scripts/build-share-images.mjs` renders them from the running dev site in
    headless Chrome. Each is the app's own visual, centered where the page draws it, with the
    app's name where the hidden card was.
  - The three drawn over Gaia's sky map credit it on the image and keep its license
    (LICENSING.md).
  - The script can't redraw the nearest stars' (`nearest-stars.jpg`): it was drawn from the
    stellar neighborhood app, gone since 2026-12-19. Among the Milky Way map's stars the Sun's
    neighbors don't show.
  - Previews are cached by address, so an image redrawn to say something else takes a new
    file name.
  - **A size comparison has a picture of its own** (2026-12-12, `public/share/compare/`): its
    frame, with the pair and its sentence ("Antares is about 680 times as wide as the Sun.")
    in the hidden column.
    - `build-share-images.mjs --pairs all` draws every comparison the sitemap lists
      (`--pairs <key>,…` some). It names each file for its key and a hash of its words, and
      records it in `src/lib/comparison-images.json` with the sentence it was drawn with.
    - The page shows it in its article and previews with it only while its own sentence is
      the same (`comparisonImage` in `lib/share-images.ts`), so a radius that changes hides
      the picture until it's redrawn. Draw them from a site with production's data, and
      again after an ingest that changes a radius. The sitemap names each beside its page
      (Google's image extension), whatever it says.
    - **They're free to reuse under CC BY 4.0** (decided by the user on 2026-12-12,
      LICENSING.md), credited to Arcosmos with a link to the page, so a reused picture links
      back. The caption says so, and the page's JSON-LD gives an `ImageObject` with its
      `license`, `acquireLicensePage` and `creditText` (`licensedImage` in
      `lib/structured-data.ts`), for image search's "Licensable" label.
    - About 80 KB each, so about 8 MB for the notable pairs, kept in the repo.
    - `share-images.test.ts` holds each listed file to the list, and every file to an entry.
  - Not built yet: an object's own picture (its portrait).
- **One canonical address per result.** An object's, a system's, a size comparison's and a
  constellation's is its page at a path (below), and its canonical leaves out what is only a
  view (picks, filters). An app's default result is the bare path, except the size
  comparison's (below). The H–R diagram, the Milky Way map and the batch resolver are always
  their bare path.
- **Every object has a page at a path** (decided by the user on 2026-12-05): the lookup app
  on that object, `/stars/betelgeuse`, `/planets/trappist-1-e`, `/objects/andromeda-galaxy`
  (`lib/object-paths.ts`; the routes `routes/{stars,planets,objects}/$slug.tsx` share
  `components/apps/lookup/ObjectPage.tsx`).
  - The section is the canonical type's: stars, brown dwarfs and multiple stars under
    `/stars`, planets (the Sun's too) under `/planets`, everything else under `/objects`.
  - The last part is the canonical name's slug (`slugOf`: lower case, accents and
    apostrophes dropped, a decimal point kept, other runs of punctuation a hyphen), read back
    as a query with the hyphens as spaces (`queryOfKey`). That loses a designation's signs
    and can lead to a namesake, so a slug is used only where resolving it gives the object
    back (`objectKey` in `server/object-keys.ts`, one request the page's own then finds in
    the API's cache). Otherwise the page is at the object's id: `/planets/<id>` for Fomalhaut b,
    whose name resolves to the star Fomalhaut B.
  - **Any other address moves there with a 301**: `/apps/lookup?q=alf Ori`, another name's
    slug (`/stars/alpha-orionis`), the wrong section, an id where the name would do, a merged
    object's id. The lookup's own search box therefore ends on the object's page. A query
    that names nothing, or several objects, stays at `/apps/lookup?q=…` to say why
    (`noindex`); a path that names nothing is a 404 showing the lookup's suggestions.
  - `/apps/lookup` without a query is still the app's own page, open on the Sun.
  - **Links to an object go to its page by id** (`ObjectLink` in `parts.tsx`, `objectLink`
    in `lib/object-routes.ts` with `idPath`), never by name: one hop to the name's page, and
    never a namesake. Checking each linked name in a batch (`POST /objects/resolve`) took
    about 0.3 s for 20 locally, too slow for every page load.
  - **Each page leads with a plain summary** (`lookup/summary.ts`), which is also its
    description: what kind of object it is (a star's from its portrait's title), its distance
    in light-years, its radius beside the Sun's or Earth's, a star's temperature, a planet's
    period. Each number names the value it came from and keeps its uncertainty: published
    values as published, a distance from a parallax and a ratio of radii rounded to theirs.
    The distance is the API's derived one (Objects, above), so the Milky Way map and the
    H–R diagram place the star there too. A star or planet with a radius links to its size
    comparison beside the Sun or Earth, at that comparison's canonical address, built from the
    page's own key (`canonicalPairKey`), so no redirect.
  - Canonical names are mostly SIMBAD's, so some slugs are designations or SIMBAD's
    spellings. The curated names (above) rename the best known: `/stars/koi-351` became
    `/stars/kepler-90` and `/objects/ori-nebula` `/objects/orion-nebula` on 2026-12-17.
- **Systems, comparisons and constellations have pages at paths too** (2026-12-05), each the
  app itself, with the object pages' rules: the app's query form moves to the page with a
  301, a query that names nothing or several things stays there (`noindex`), a path that
  names nothing is a 404 saying why, and the app without a query is its own page (but the
  size comparison's, below).
  - **A system's page** (`/systems/trappist-1`, `routes/systems/$slug.tsx`,
    `components/apps/system/SystemPage.tsx`) is keyed by its root, the object the viewer
    names it by: the system object, else its star. A planet or another star of the system
    moves to it; a planet named keeps its place as `compare`, which stays a search
    parameter and out of the canonical. The root's slug is used where its words give the
    same system back (`systemKey` in `server/system.ts`). A system with no planets is
    `noindex`.
  - **A comparison's page** (`/compare/sun-vs-betelgeuse`, `routes/compare/$pair.tsx`) joins
    its two objects' keys, each as an object's page has it, by `-vs-` (`pairKey`); a key
    with "vs" as a word takes the object's id (`pairSide`). Either order is a page, since the
    reader chose the sides, but the canonical puts the smaller body first, equal sizes by key
    (`canonicalPairKey`). An object beside itself, or a side that can't be drawn, is
    `noindex`.
    - **It reads as an article under the drawing** (`sizes/article.ts`, `ArticleView.tsx`,
      2026-12-12, on the user's request to rank for searches such as "sun vs antares
      size"). It's in the server's HTML, so a search engine reads what the drawing shows:
      - how many times wider, with the diameters in km and miles;
      - how many fit inside by volume (a Solar System planet's from its equatorial and
        polar radii);
      - a table of radius, diameter, volume and distance from the Sun;
      - for a star reaching 0.1 au or more, where its surface would be in the Sun's place,
        against the planets' orbits;
      - each body's summary (`summaryOf`), and how each radius was measured: its inputs,
        their papers and their share of the uncertainty.

      Its numbers follow the apps' rules: published values as published, computed ones
      rounded to their uncertainty. `article.test.ts` holds its wording.
    - Its title gives the ratio ("Sun vs Antares size comparison: 680 times wider"), and
      its description the volume.
    - **It links other comparisons by their own addresses** ("More size comparisons",
      `sizes/related.ts`): the notable ones that draw either body, the larger's first, up
      to 12, then the index `/compare`. `notableComparisons` (`server/comparisons.ts`)
      resolves `NOTABLE_PAIR_GROUPS` in batches and keeps the answer an hour per isolate.
  - **The size comparison has no page of its own** (decided by the user on 2026-12-11):
    `/apps/sizes` without a query moves (301) to the pair it opens on,
    `/compare/sun-vs-betelgeuse` (`SIZES_HOME` in `sizes/examples.ts`).
    - **Why:** the app's page drew that pair at another address, so searching the pair
      again moved the reader to the pair's page. Folding the pair into `/apps/sizes`
      instead would have lost the page titled for "sun vs betelgeuse size comparison".
    - **The cost:** no page is titled for "star size comparison" alone. So that pair's page
      says "star size comparison" in its title, and `appHead` describes it as the app
      (`WebApplication`), since its canonical is the app's own address.
    - **Links:** the app list names it as the app's `opensAt`, so the menus, footer, cards,
      sitemap and structured data reach it directly (`appLink`, `appPath` in `app-list.ts`).
      The app's route still names it for its head and share image. Links with a query
      (`/apps/sizes?a=Sun&b=…`) still move to their pair's page.
  - **A constellation's page** (`/constellations/orion`, `routes/constellations/$key.tsx`)
    is the carousel on it; the picked star stays a search parameter. Paging moves from one
    constellation's page to the next on the one route, so the carousel isn't remounted and
    slides. `/apps/constellations` opens on the first and keeps a pick there;
    `?c=` moves to the constellation's page.
  - **Links into the apps by query stay** (`/apps/sizes?a=Sun&b=<id>`,
    `/apps/system?q=<id>`): one hop to the page, as a link to an object's id is. But where
    the keys are known, a comparison is linked at its own address: from an object's page,
    `/largest-stars`, `/compare` and the other comparisons.
- **A title names the search its page answers**, from the page's own data where it has it:
  "Betelgeuse: size, distance and temperature", "TRAPPIST-1 system: 7 planets and their orbits",
  a pair's ratio in its title and description. An app's own page is titled for the app's search
  ("Star size comparison: any two stars or planets to scale"). The wording helpers are
  `components/apps/head-text.ts`.
- **A panel's H1 reads the app's name before its title** ("Star size comparison: Sun vs
  Betelgeuse"), unseen, so every app page's heading names the app as well as the result: the
  header's `lead`, joined by `headingLead` in `head-text.ts`.
- **`noindex`, and no canonical,** for a query that found nothing or can't be drawn (a system
  with no planets too), and for an object known only by its computed Gaia id
  (`isComputedGaiaId`): 1.8 billion pages with nothing to say. Signed-in pages carry
  `noindex` too, and robots.txt lets them be crawled so it is seen.
- **Star lists** (2026-12-05, `components/lists/`, `server/lists.ts`): pages that answer a
  search with a table, read from the API on each request, with the request that gives the
  same list (to copy as curl) and the catalogs it came from.
  - `/nearest-stars`: the nearby-stars table's first 100 rows by distance (`GET /stars`),
    less the Sun's own. Distances are the API's, rounded to their uncertainty; parallaxes
    and magnitudes as published, CNS5's G from Hipparcos marked.
  - `/brightest-stars`: Hipparcos's 100 brightest by Hp (`GET /stars/bright`), each at the
    API's distance, the one its page gives; a dash where the API gives none.
  - `/largest-stars`: a hand-picked set of well-known large stars (`LARGE_STARS` in
    `components/lists/large-stars.ts`), each fetched with `GET /objects/{q}` and ranked by
    the radius the lookup leads with (`starRadius`), with its evidence. A star whose only
    radius is Gaia DR4's model is left out: on 2026-12-05 NML Cyg's model radius was 171
    R☉. The API can't sort every star by radius, so the page says it ranks a chosen set.
    Each star links its comparison with the Sun at that page's address (`withComparisons`,
    one batch of `objectKeysOf` in `server/object-pages.ts`).
  - `/constellations`: an index of the viewer's figures, from `figures.ts` alone.
  - `/compare` (`routes/compare/index.tsx`, 2026-12-12): every notable comparison
    (`NOTABLE_PAIR_GROUPS` in `lib/notable-objects.ts`) under its group's heading, each at
    its own address. Without the API, it says so, as the other lists do.
- **Crawlable links:** the header's menus render their links only when opened, so the footer
  (`SiteFooter.tsx`) and the hubs `/apps` and `/sources` link every app, star list and source
  in the server's HTML. All of them, the home page and the sitemap read the list of apps from
  `components/apps/app-list.ts`, in its order (the Milky Way map, the size comparison and the
  object lookup first, the user's choice of 2026-12-19), and the footer and the sitemap the
  star lists from `components/lists/lists.ts`. Add an app or a list there. Every list links an
  app with `appLink`, which leads to the page it opens on (`opensAt`) where it has no page of its
  own.
- **Structured data** (`lib/structured-data.ts`), as one JSON-LD graph per indexed page: the
  site and its publisher on the home page, each app's own page as a free `WebApplication`
  (`appHead`; for an app with no page of its own, the page it opens on), breadcrumbs
  everywhere else (a result's crumb is its title up to the colon), and each lab activity as
  a `LearningResource`. Only leaf routes give it: the router doesn't dedupe JSON-LD as it
  does meta tags.
- **`/sitemap.xml`** (`lib/sitemap.ts`) lists the home page, the hubs, every app, star list,
  constellation, source, lab and activity, the reference, the guides, pricing, about,
  contact, the accessibility page, the privacy policy and the terms of service, each by its
  canonical address. Then the pages of well-known objects, systems and comparisons (`lib/notable-objects.ts`),
  resolved in batches when it's asked for (`server/object-pages.ts`, about 0.6 s for some
  500 addresses):
  - objects: the constellations' stars, the literature compilation's, the Solar System,
    famous nearby stars, exoplanets and deep-sky objects;
  - systems (`NOTABLE_SYSTEMS`), each named by its root, so its key is its object's;
  - comparisons (`NOTABLE_PAIRS`, the groups' pairs in one list), each written smaller
    first, as its canonical has it, with its picture where it has one (`<image:image>`).

  The systems and pairs were each checked against their pages on 2026-12-05; one that
  stops drawing or changes order should leave the list.

  If the API can't be reached it lists the rest, kept 5 minutes instead of a day. Other
  object pages are found through links, as the constellations' tables link their stars.
  `frontend/public/robots.txt` names it.

  Its labs' pages are on the labs' host. One sitemap may list another host's pages when that
  host's robots.txt names it, and both hosts serve the same static `robots.txt`.
- **AI crawlers are welcome, for search and for training alike** (decided by the user on
  2026-12-05). `robots.txt` names the best known in its one group, under the same rules as
  every crawler: never give one a group of its own, which it would follow instead. Keep
  Cloudflare's managed robots.txt and its AI bot blocking off for the zone: either would shut
  them out whatever our file says.
- **What crawlers are kept from** (2026-12-29, decided by the user). From 2026-12-22 crawlers walked
  the nearby-stars table through each star page's list of its nearest stars: about 250,000
  different objects and 2 million page renders in a week, mostly asked for once, so no cache
  helped, and $9 of Workers CPU.
  - `robots.txt` closes `/apps/*?q=`, and `/compare/` but for the well-known pairs, which it
    allows by name. `lib/robots.test.ts` holds that list to `comparison-images.json`, so a new
    pair, or one whose order changes, is changed in both.
  - `rel="nofollow"` is on the links of a page's nearest-stars table (`nofollow` on
    `ObjectLink`), its system and Milky Way map buttons, and its comparison unless that is a
    well-known one. A new list on every object's page needs it too.
  - Objects' pages stay open. The well-known ones are found by the sitemap and the star lists.
  - Link previews (Twitterbot, facebookexternalhit, LinkedInBot) have a group of their own,
    since they fetch only what someone shared.
  - Neither stops a crawler that ignores them. That takes a WAF rule.
  - **Reading Cloudflare's numbers:** `/_page-cache/*` and `/_cache/*` rows are the Workers'
    own Cache API calls, not requests. A 504 is a lookup that found nothing, a 204 a stored
    page. `X-Page-Cache` on a real response says whether the page cache works.
- **The API reference is written out on the server** (2026-12-05, `routes/docs/api/index.tsx`,
  `server/docs.ts`): every route of the OpenAPI document, with its description, parameters, body
  and responses, in the page's HTML. The errors more than half the routes give word for word
  (401, 429, 500, 503) are listed once (`commonResponses`). Descriptions are rendered by
  `components/docs/Markdown.tsx`, which reads only the markdown they use (paragraphs, flat
  bullets, code, bold, italics, links) and passes no HTML through. Each route's "Try it" opens
  Scalar at `/docs/api/interactive` on Scalar's own anchor (`api-1/tag/<tag>/<METHOD><path>`).
  That page and the API's own `/api/v1/docs` (`X-Robots-Tag: noindex`) stay out of search
  results.
  - **It reads a description's shape** (`outline` in `components/docs/topics.ts`, 2026-12-06):
    the first paragraph is shown, and the paragraphs that open with a bold title ending in a
    full stop (`**Units.** …`) are topics. A route folds its topics, and any other paragraphs
    after the first, into `<details>` rows under their titles, still in the HTML. The API's
    introduction becomes the Overview: each topic a section of its own in the contents,
    except those starting "What" (`CONTINUES`), which go under the one before (Versioning).
    So write a long description in the API as a lead paragraph, then titled paragraphs.
  - Its contents mark the section being read (`useReading`), and share their look and the
    reference/guides switch with the guides' (`components/docs/Contents.tsx`).
- **Guides** (2026-12-05, `routes/docs/guides/`, `components/docs/guides/`): ten pages
  under `/docs/guides`: getting started, one per SDK, the MCP server, then each how to do one
  thing with the API (names, exoplanets, nearby stars, cone search and cross-match, Gaia,
  measurements). The reference's contents, the footer and the sitemap link them.
  - `GUIDES` in `guides.ts` lists them in reading order, with each page's title and
    description. A new guide is a route and an entry there.
  - Every example is in `examples.ts`: the request, from which `curlOf` writes the curl, and
    the same in the TypeScript and Python SDKs, which assume a client named `astro`. All three
    are in the server's HTML; the reader's choice shows, kept in localStorage for every page.
  - The snippets' comments and the trimmed answers (`Answer`) are what the production API
    answered on 2026-12-29. Each snippet was type-checked (tsc, and mypy's strict mode) and run
    against it then, with SDK 0.2.0 installed from its packed files. Do the same after changing
    one, or after a change to a route or the SDKs that one uses.
  - **The SDK guides** (`typescript.tsx`, `python.tsx`, 2026-12-06): installing, the
    client, a first request, how a method is called, pages, values and units, errors and
    retries, options, any operation by id, Python's async client, and every method.
    - The method reference is `SDK_GROUPS` in `sdk-methods.ts`, drawn by `SdkReference.tsx`:
      each method's call in both languages, its route (linked to the reference), its optional
      parameters, and whether it pages. Each error code's class is `SDK_ERRORS` there.
    - `sdk-methods.test.ts` holds both to the SDKs: every operation listed once (but
      `WEBSITE_ONLY`), routes, paging and parameter names as `OPERATIONS` in `@arcosmos/sdk`
      gives them, each method on the TypeScript client, the Python generator's `METHODS`, and
      every error code with its class in `errors.py`. A new route fails it until it is listed.
  - **The MCP guide** (`mcp.tsx`, 2026-12-11): getting a key, connecting Claude Code, a
    project's `.mcp.json` (Claude Code, and GitHub Copilot in VS Code), Claude's custom
    connectors, other clients, questions to ask, the tools, what an answer holds, errors and
    limits.
    - The tool list is `MCP_TOOLS` in `mcp-tools.ts`, each with the routes it calls.
      `mcp-tools.test.ts` reads `api/src/mcp/tools.ts` and fails when a tool is added,
      renamed or reordered, or calls other routes, until the list follows.
    - Its sample answer is Betelgeuse's `get_object` summary as production's data gives it on
      2026-12-29, trimmed. Its client set-ups follow each client's docs as read that day;
      Cursor's were unreachable, so it isn't named.
- **Code in the docs is colored as VS Code's Dark+ colors it** (2026-12-06,
  `components/docs/highlight.tsx`, `shiki.tsx`): Shiki with VS Code's TextMate grammars for
  bash, TypeScript, Python and JSON, on its JavaScript regex engine (no WebAssembly).
  `Highlighted` gives a text's colored spans, to put in a `<code>`; `CODE_TEXT` is the
  theme's plain text color.
  - **The server colors the HTML; the browser loads Shiki lazily** (about 80 KB gzipped, a
    chunk of its own). `createIsomorphicFn` gives the server the module itself and the
    browser a `lazy` import, behind `Suspense`, so React keeps the server's colored HTML until
    the chunk arrives. A page reached by a link shows its code plain for that moment.
  - Importing `shiki.tsx` from the browser's side directly, or choosing by
    `import.meta.env.SSR`, puts Shiki back in the pages' own chunks: check `vp build`'s
    output for a `shiki-*.js` chunk of its own after changing either module.
  - `shiki.test.ts` checks that every example comes back as written, and some of Dark+'s
    colors.
- **A path that matches nothing** is a 404 with a page of its own (`notFoundComponent` in
  `__root.tsx`); `/docs` redirects to `/docs/api` (301). The workers.dev copy is off
  (`workers_dev: false`).

**The design system** ([DESIGN.md](frontend/DESIGN.md), decided by the user on 2026-12-19): the
apps' interface grew into the whole site's. Read DESIGN.md before making or restyling a page.

- **Every page is made of it:** a shared layout (`ContentPage` for an ordinary page), the
  components in `frontend/src/components/ui/`, and the colors, text sizes and corners that
  `frontend/src/styles.css` names. What a page lacks is added there, for every page, never styled
  on the page. `/dev/design` shows it all, in development only.
- **What changed when it grew** (the older pages' look is gone, not an alternative): surfaces are
  neutral, not tinted purple, and nothing glows; titles and labels are in sentence case, with no
  capitals or spaced letters; 13 px is the smallest text to read, and 11 is for badges, counts and
  axes.
- **`pnpm check:design` holds it, in CI** (`scripts/check-design.mjs`). It fails on:
  - a page with none of the shared layouts;
  - a button, a `<select>`, or a link drawn as a button or a card, with none of the shared looks;
  - a slider, a checkbox, a card or glass of a page's own;
  - a text size, corner, color or weight that `styles.css` doesn't name, or capitals and spaced
    letters.

  Each exception names its file, its rule, how many and why (`EXCEPTIONS`). A new look goes in
  `ui/looks.ts` and the script's `BUTTON_STYLE`. It can't see whether the part chosen is the right
  one, nor whether a picked star is a `StarPick`, so those need looking at.
- **A switch's title and description say what turning it on does** (the user's rule, 2026-12-20),
  and read the same whichever way it's set: "Ask for student names", never a line about how things
  are while it's off. What off means may follow, as "When this is off, …" (`Switch` in
  `ui/controls.tsx`).
- **Not held to it yet:** the labs' frame (`labs/shell/`) and `apps/scale/`, whose look is still
  being worked out (Classroom).

**Demo apps** live under `/apps` (`frontend/src/routes/apps/`, components in
`frontend/src/components/apps/`) and are listed in the header's Apps menu. Each is an ordinary
API client:

- Its server functions relay API bodies unchanged. Each calls `api(app)` with its own label.
- It shows the calls it made, as curl and JSON (`ApiCallsSheet`). The curl command sends
  `$ARCOSMOS_API_KEY`, never the site's key.
- It prints values as published, never rounded. A value the API computes (in `derived`) is
  rounded to its uncertainty, with the value as computed on hover (`roundToUncertainty`,
  `@arcosmos/astronomy`'s, through `format.ts`). The API itself returns it in full.
- **It has the shared interface, without being asked** (the user's rule, 2026-12-18). This binds
  every new app, and every change to one:
  - an app that draws something is a `Viewport` with a `ViewportPanel` (below);
  - one that doesn't, such as a list or a form, is an `AppShell` (`AppLayout.tsx`), with the same
    buttons, small text and `PageCards.tsx`;
  - its buttons, text sizes, cards and menus come from the design system (above) and
    `viewport/card.tsx`. What they lack is added there as an option for every app, never styled in
    one app;
  - a picked star is a `StarPick`.

  Only a different design the user asks for is an exception. The labs' frame is one (Classroom).

  `pnpm check:design` holds an app to more than other pages: one under `routes/apps/` must have a
  `Viewport` and the shared panel, or `AppShell`, and be listed in `app-list.ts`. It follows the
  page's imports through `components/apps/`. The type checker requires a Viewport's `panel`.

**The search boxes complete names as they are typed** (`NameCompletionBox` in
`components/apps/NameCompletion.tsx`, `completeNames` in `server/names.ts`, `GET /names`):
the panel's box (lookup, system, the Milky Way map, H–R), both of the size comparison's, and the
home page's request box.

- The box stays a plain input in a GET form, so it works before the page hydrates; the list
  is an ARIA combobox popup (a Radix popover, portalled into a full-screen frame).
- Names are asked for once typing pauses for 150 ms, from two letters or digits, with the
  app's label, and kept per app and query for the page's life.
- Arrow keys move through the list, Enter picks a name (or submits the text as typed when
  none is chosen), Escape closes it. Typing clears the choice, and the pointer makes one only
  by moving (`onMouseMove`): a list that opens under a resting pointer chooses nothing.
- A pick requests the object by the completion's `query`: the panel searches at once; the
  size comparison fills the field, and compares when the other field is filled.
- The server function returns null on any error, which shows as no list and isn't kept, so
  the next keystroke asks again. The same goes for every answer a page keeps: never an error.
- Checked in headless Chrome on 2026-12-01: "Betel" offered Betelgeuse, Down and Enter
  opened `?q=Betelgeuse`; "Steph" in the size comparison offered Stephan's Quintet,
  Stephenson 2-18 and Steph 545.

**A bare number in any app's search is a catalog number** (`identifierOf` in
`frontend/src/lib/identifiers.ts`): up to six digits is a HIP number (`70890` is sent as
`HIP 70890`), and 10 to 19 digits a Gaia DR3 source id. Only those two catalogs so far.

- It is applied where every identifier leaves the site, `identifierParam` in
  `server/api.ts`, and where one is shown in a curl command, `pathSegment` in
  `ApiCallsSheet.tsx`, so the two agree. The search box keeps what was typed.
- The batch resolver doesn't: its lines go in a POST body, as written.
- **The router keeps a whole number of 16 digits or more as text**, for every route
  (`parseSearchValue` in `router.tsx`). Read as JSON, the router's default, a Gaia id in
  a link (`?q=5853498713190525696`) was rounded past 2^53 and named no source.

Shared pieces (layout, search box, error states, formatting) sit at the top of
`frontend/src/components/apps/`, and each app's own components in a folder named for it.

**An app that draws something gives the drawing the screen, as a video player's theater
mode does** (decided by the user on 2026-12-05). It uses the shared viewport
(`components/apps/viewport/`), and every new app with a visual should too:

- **`Viewport`** is the frame.
  - It takes the full width of the window, from just under the site header down to 4.5rem
    above the window's bottom, where the page below begins to show (`FRAME`). On a phone it
    is the whole screen below the header. No page margin or maximum width: an app is the one
    thing on the screen.
  - What's picked on the visual is the Viewport's `pick`, as `PickSection`s. It reaches the card
    through the viewport's context, so it's in the server's HTML.
  - A visual adds its own buttons with `ViewportControls`, as `ViewportButton`s, each with its
    word in a `ButtonWord`; they are portaled into the dock.
  - While it fills the screen, menus, tooltips and sheets portal into it
    (`components/ui/portal-container.tsx`): nothing outside a full-screen element shows.
- **Every app shares one interface, the Milky Way map's** (decided by the user on 2026-12-18:
  "the same text and button styles", reusable, with options for the apps that need them).
  `Interface` (`viewport/Interface.tsx`) places its pieces over the visual, and nothing else
  floats over it but labels drawn on it:
  - **the search box** at the top left (`SearchBox.tsx`), on a phone across the top;
  - **the card** under it (`card.tsx`), on a phone a sheet across the bottom, at most 46% of
    the frame;
  - **full screen,** alone in the top right corner;
  - **the dock** along the foot (`Dock.tsx`): the visual's own buttons, the examples, the ?
    popover of the keys and gestures, and the API calls. Its words show from `xl` up. Below
    `lg` it goes to the top right: a `strip` down the side for a map, else a `menu` under one
    button;
  - **a credit** at the bottom right from `md` up, where the sky drawn needs one
    (`MILKY_WAY_CREDIT`). The page below gives it at every width.
- **`ViewportPanel` is that interface for an app** with a result to show. Its options:
  - `header`: the title, what it is (`kind`), its one number (`figure`: "562 light-years
    away"), what can be done with it (`actions`, as `Tiles`), and its key values (`facts`,
    each naming its source on hover). `lead` goes before the title in the page's H1, unseen;
  - `children`: the app's own controls, each group a `CardPart`;
  - `notices` for this result, and `notes` true of every result, folded at the card's end;
  - `pickLast` keeps what's picked under the result, for the system viewer, which always has
    a planet picked. Otherwise a pick leads the card, the result smaller under it;
  - `inline`, the same at the top of a page with no visual;
  - `credit`, `help` (`HelpItem`s, by whether the frame fills the screen; F and I are added),
    and the examples.

  An app with more than one query passes its own form as `search` instead of `to` and `q`, in
  the shared look (`SEARCH_BOX`), and its examples as `ExampleLink`s: the size comparison's two
  boxes, the constellations' picker. An app with one
  query whose examples set more than it, as the H–R diagram's set filters, adds them as
  `exampleLinks`. An app that acts
  on a query in place passes `onSearch`. The box
  then navigates only before the page hydrates. Requests that aren't API calls can join the
  calls in a tab of their own (`ApiCall.content`), as the Milky Way map shows its octree
  files.
- **An app that needs another card composes the same parts.** The Milky Way map does
  (`gaia/GaiaInterface.tsx`, `gaia/StarCard.tsx`): its card is the picked star's alone, with the
  star's portrait across the top, and a caption on the sky says what the map holds while nothing
  is picked. Such a card is measured for the insets with `setCard`.
- **One look.** Style an app's interface with these, not its own classes, and change the look
  there. All but the last are the whole site's, in `components/ui/`:
  - `looks.ts`: the glass (`GLASS`, `MENU`, and `LABEL_GLASS` for a label on the visual), the
    search box, text straight on the sky (`ON_THE_SKY`), and the buttons: `PLAIN_BUTTON` and the
    smaller `CHIP`, each made the main one with `MAIN` or a quiet one with `QUIET`;
    `ICON_BUTTON`, `ROUND_BUTTON`, `ROW_BUTTON` (a list's row) and `LINK_BUTTON` (one in text);
  - `controls.tsx`: `SEGMENTS` and `segment` for a choice, `ToggleButton` for a switch, `Slider`,
    `SELECT`; and `facts.tsx`: `Facts`, `GroupLabel`, `FINE_PRINT`;
  - `viewport/card.tsx`: the card's parts (`CardHeading`, `PickSection`, `CardPart`, `Tiles` and `Tile`,
    `ValueTabs`, `AllValues`, `NotesFold`, `CardScroll`).

  A card's text is 13 px or more, but for badges and the count beside Notes. A value is in the
  site's own type, with its error under it; monospace is for values in full (All values, the
  tables) and code. A `Tile` is an icon over its word, `main` (purple) for the one thing most
  worth doing. One alone is a row across the card.
- **A picked star reads the same in every app** (`components/apps/pick/`): each kind of pick gives
  a `StarInfo` (`nearbyStarInfo`, `brightStarInfo`, and the Milky Way map's own), which
  `StarPick` draws, with the app's own tiles and facts added. `MeasureBox` is the Milky Way
  map's measuring. `useStarObject` asks for a pick's object and
  classifications, with the app's own server function, for its portrait or its size.
- **A scroll inside the frame never moves the page** (`viewport/wheel.ts`, decided by the
  user on 2026-12-05: the pointer in an app means the app).
  - A visual that zooms (the size comparison, the Milky Way map, the H–R diagram) takes
    every wheel over it, Ctrl or not, and zooms at once. It also takes the focus
    (`focusVisual`), so its keys work from then on, unless the person is typing in a field.
  - Over the interface, a scroll scrolls the card, or whatever inside it still can, and
    otherwise nothing (`containWheel`). Not by `overscroll-behavior`, which does nothing for a
    box that doesn't overflow, and would keep a phone's swipe on the sheet from reaching the
    page.
  - A visual with nothing to zoom (the portrait, the orbits, the constellations) leaves the
    wheel to the page. The strip below the frame always scrolls it.
- **The card hides to a bar and comes back** (its button, or I with focus in the frame). The bar
  holds the result's title (and `header.detail`) and brings it back, as a new pick does. Hidden,
  the card stays mounted, so what's typed in it is kept. Focus follows the buttons.
- **The free area.** `useViewport().insets` is the part of the frame the interface leaves free
  (`insets.ts`).
  - The card takes a column off the left, or, as a phone's sheet, a band off the bottom. Hidden,
    it takes nothing. The search and the dock take their bands too.
  - Put the visual in a `Stage`, which is that area, or draw across the whole frame and center
    in it. The portrait draws across it, so its background runs edge to edge.
  - A visual may ignore the insets and center on the whole frame, the card floating over it. The
    Milky Way map does: it is a space to turn and zoom, not a picture to frame.
- **Full screen.** It uses the Fullscreen API, or on iPhone, which allows that only for video, a
  top-layer popover over the window. A z-index can't rise above the fixed site header there.
  The frame stays mounted across searches, so a new search stays full screen.
- **Hiding the interface.** A `hideable` Viewport hides all of it on H
  (`useViewport().bare`), fading it out and making it `inert`, and the visual draws itself
  alone. H or Escape brings it back. The Milky Way map opts in.
- **Scripts that draw an app without its interface** hide `[data-interface]`, and center the
  drawing beside `[aria-label="Details"]`, the card (`build-share-images.mjs`, the private repo's
  `build-lab-cards.mjs`). Keep both names.
- **The rest of the page.** Everything else the app shows follows below the frame, in `PageBody`.
  A result with nothing to draw uses `PanelPage` instead: the panel, `inline`, at the top of an
  ordinary page.
  - That covers a query that didn't resolve, an object with no portrait, and a system with no
    planets.
  - Those pages share `Message` (`ui/message.tsx`: why there's nothing to show), and from
    `PageCards.tsx`, `Reading` (how to read the drawing) and `LabPointer`. Their small buttons
    are `CHIP`s.
- **Default result.** Without `q`, each visual app shows a default result: the Sun for lookup,
  TRAPPIST-1 for the system viewer.

- **Object lookup** (`/apps/lookup`, and each object's page, `/stars/betelgeuse`: see Search
  engines). Its links to other objects go to their pages by id, because a canonical name can
  resolve to a namesake: `Fomalhaut b` finds the star Fomalhaut B. Stars,
  brown dwarfs, neutron stars and black holes get an animated WebGL portrait
  (`components/apps/portrait/`), which fills the viewport.
  - The panel's key facts (`lookup/facts.tsx`) are the first four of a list of quantities the
    object has, one list for planets and one for everything else. Where several catalogs
    publish one, SIMBAD's is shown, then the archive's, CNS5's, JMDC's and GCNS's. A derived
    value comes first, rounded, unless it was derived from an estimate and a catalog
    publishes the quantity. Gaia DR4's model temperature, radius and mass come last in
    their slots, labelled "(model)": FLAME's radius before GSP-Phot's, and for the others
    ESA's preferred value first. The Sun falls back to its reference values.
  - **The overview shows a radius under the position** (`RadiusBlock.tsx`), best evidence first:
    1. one derived from a measured diameter (rounded), with its two inputs;
    2. else a published one;
    3. else one derived from an estimated diameter, or inferred from a luminosity and a
       temperature, labeled as such (`radiusEvidence`: measured, estimated, inferred);
    4. else Gaia DR4's model radius, FLAME's before GSP-Phot's (`usableModelRadii`), as a
       model estimate with its percentiles and FLAME's note and flags (evidence `model`), but
       never for a white dwarf (below).

    Every other radius follows below it, an estimate or a model passed over included. A
    derived value with no uncertainty (its inputs were published without errors) is printed
    to three significant digits after "≈" (`roundToSignificant`). The size comparison and the
    constellations' star card rank radii the same way (`starRadius`, `radiusEvidence` in
    `sizes/radius.ts`).
  - **A published radius worked out at another distance says so** (`otherDistancePc` in
    `sizes/radius.ts`, 2026-12-29, for the Garnet Star: its 972 R☉ assumes 641 pc, and Gaia
    DR4's parallax puts it at about 1,375). The summary, the page's card (a notice) and the
    radius block then give the distance it assumes, and that the two don't belong together;
    the size comparison's article has the summary.
    - It reads the assumed distance from the value's note, so **a radius's note in
      `literature.toml` starts "Assumes d = 641 pc" or "Assumes a parallax of 34.7 mas"**. A
      test reads every such note in the file.
    - It's said past 10% (`SAME_DISTANCE`), only where the published radius is the one shown.
      S Per and Westerlund 1-26 say it too.
  - **A nearby star's page lists the stars nearest it** (`lookup/NearbyStars.tsx`,
    `#nearest-stars`, 2026-12-19), between the overview and the tabs: the ten nearest within
    20 ly by `GET /objects/{id}/nearby`, then 50 more at a time (`listNearby`). Each row gives
    the star and its type, its distance from this star and from the Sun, G, and its planets,
    linked to the system viewer. "Nearest stars" among the card's buttons leads to it, out of
    full screen if need be, as does a picked star's on the H–R diagram.
    - It took the place of the stellar neighborhood app (Milky Way map, below), and is in the
      server's HTML, for a search such as "stars near Proxima Centauri".
    - **Which objects ask** (`mayBeNearby` in `nearby/reach.ts`): not a planet, and with a CNS5 or
      GCNS record or a derived distance within 130 pc. Records alone don't tell: most of the
      table's 269,000 objects are reached only by the Gaia id SIMBAD lists, and have no record of
      either. One the API calls `outside_coverage` shows no section.
    - The Sun's row says 8 planets by hand: the API counts the archive's only.
  - **No app uses Gaia DR4's model values for a white dwarf** (2026-12-18, the user's
    decision):
    - its radius, in the summary, the radius block, its links to comparisons and the size
      comparison (`usableModelRadii`, `WHITE_DWARF_MODELS` in `sizes/radius.ts`);
    - its temperature, radius and mass among the key facts (`factFor`);
    - its temperature, to color the portrait. A candidate (`WD?`) with nothing published is
      drawn at 12,000 K, as a `WD*` with no spectral type is.
    - **Why:** Gaia DR4's models have no white dwarfs among them. Of 332 with a published type,
      sampled out to 91 pc, 261 have a model radius, all fitted with ordinary cool stars'
      spectra (MARCS). The median is 0.089 R☉ (GSP-Phot) and 0.159 (FLAME), where a white
      dwarf is about 0.01. The 19 under 0.025 are near it by accident: every one is put at
      about 6,600 K, whatever its color. The temperatures are as wrong, half of them under
      3,100 K: Sirius B's is 3,495 K, where it's measured at 25,922 K. The masses follow from
      both.
    - **Which stars:** those whose portrait is a white dwarf's (`isWhiteDwarf`), so by a
      published type, a SIMBAD type, a candidate one (`WD?`) or Arcosmos's estimate. A K dwarf
      with a white dwarf beside it (V471 Tau) keeps its model radius.
    - **What shows instead:** a measured, published or JSDC-based radius where there is one
      (WD 1856+534's 0.0131 R☉, and the literature compilation's four), else "None known", and
      why. The size comparison refuses the star and says why. A temperature shows only where
      one is published. The Measurements tab, the API and the MCP server still give ESA's
      values as published.
    - `starRadius`, `keyFacts` and `RadiusBlock` all require to be told, so a new caller can't
      forget.
    - **Sirius B's two notable comparisons** had said it is 16.9 times as wide as Earth. By its
      measured radius it is the smaller, so that pair is now `sirius-b-vs-earth`.
  - The portrait is drawn from the spectral type, SIMBAD types and any published temperature
    or measured B−V (below), and its caption, in the card, names them. With none of
    those, Gaia DR4's model temperature colors it (ESA's preferred value, `modelTemperature`
    in `format.ts`), as for a star known only to Gaia; the caption says "model temperature".
  - **A star with no published type gets an estimated one** (`portrait/estimate.ts`,
    2026-12-18, on the user's request), always marked as one: "Likely a red giant", with an
    "Estimate" badge that says on hover what it's from. It's on the Milky Way map's card, on the
    star's own page, in the size comparison, and in the summaries they share ("The type is
    Arcosmos's estimate"). All three take it from `portraitWithEstimate`, so they agree.
    - **When:** only where the portrait says no more than "a star" (`typed` in
      `portrait.ts`), so a published spectral type or SIMBAD type always wins. Not where
      SIMBAD's types say the rules don't hold (`ELSEWHERE`: young stars, Cepheids,
      cataclysmic and X-ray binaries).
    - **From the object's own values** (`placeOf`): G, BP and RP, all from Gaia DR4, else DR3,
      else CNS5. Its distance is by the Gaia octree's rules: the corrected parallax, else
      GSP-Phot's distance, else the API's derived one, since DR4 gives a star it fits an orbit
      to no parallax (40 Eri B).
    - **Not where its values can't be trusted:** ESA flags G as unreliable, or BP and RP don't
      add up to G (`EXCESS_MAX`, Riello et al. 2021's corrected flux excess beyond 0.2). Beside
      a bright star, BP and RP take in its light: HD 127170 B's add up to twelve times its G,
      and it passed for a white dwarf. Of 160 faint blue nearby rows tried, two of the five
      untyped ones were such.
    - **How** (`likelyKind`): by its place on the H–R diagram against the nearby-stars
      table's main sequence. Within 70 pc its color and absolute G count as measured
      (GSP-Phot puts 1.9 mag of dust before 61 Cyg A, at 3.5 pc). Farther, GSP-Phot's dust is
      taken off, and a star without it gets no label.
    - **What it says:** red giant, red, orange, yellow or white dwarf; only a class for hotter
      stars (F-type, A-type, hot blue), whose dwarfs and giants lie too close to tell apart.
      None for supergiants, subgiants, subdwarfs (Kapteyn's Star), the hottest white dwarfs,
      what may be a brown dwarf, or a blue star fainter than white dwarfs are, whose color is
      off.
    - **How it's drawn** (`AssumedType`, which `portraitOf` draws an untyped star by): at its
      kind's size, though a hotter star, given only a class, is still a dwarf. Its temperature
      stays Gaia DR4's model one, but for white dwarfs, which GSP-Phot has no models of, and
      stars within 70 pc: those take that of their own BP − RP.
    - **Checked on 2026-12-18:**
      - Against 863 stars past 125 pc with a spectral type in SIMBAD: giant or dwarf right for
        366 of the 376 it calls one that SIMBAD gives a class V, III or II; class within one
        letter for 739 of 747; no label for 116.
      - On 540 stars sampled as clicks in the Milky Way map: 250 had no type, and 238 of
        those get a label. Gaia's own letter from the spectrum (`spectral_type_estimated`) agrees
        within one class for 234 of the 236 that have one.
    - **In the size comparison** (`outcomeOf` in `sizes/outcome.ts`) it sets only the star's
      look. Its radius is found as any star's is. The label is in the card, under the zoom
      bar, and on the star's card.
  - **A spectral type's temperature depends on its luminosity class** (`typicalTemperature`
    in `spectral.ts`, 2026-12-14), the class the star is drawn at, so one from its SIMBAD
    types too. It's used only where no temperature is published.
    - **Giants and bright giants:** van Belle et al. 2021 (ApJ 922, 163), the giants'
      interferometric scale, G1 to M8 III.
    - **Supergiants and hypergiants:** Levesque et al. 2005 (ApJ 628, 973), Table 5, K1 to
      M5 I; before K1, the giants' values.
    - **Everything else** takes main-sequence values, as do evolved stars before their scale
      begins (a B supergiant).
    - **Why:** on the main sequence's scale, Arcturus (K1.5 III, no published temperature)
      was drawn at 5,028 K, nearly as white as the Sun; it is now 4,487 K, orange. Its
      `Fe-0.5` also read as emission, as did `pec` and `He-wk`, which drew flares on K and M
      dwarfs.
  - **A star is colored as a model spectrum of its temperature and size, not a blackbody**
    (`starColor` in `spectral.ts`, 2026-12-14). The colors are `model-colors.ts`: PHOENIX-ACES
    spectra (Husser et al. 2013, solar metallicity) through the CIE 1931 functions, every
    100 to 400 K from 2,300 to 12,000 K, for dwarfs, giants and supergiants.
    - **Why the size matters:** a cool star's metal lines and molecular bands deepen as its
      gravity falls, so at one temperature a supergiant is a deeper orange than a giant, and
      a giant than a dwarf. At 3,690 K a supergiant's model has B−V 1.70, as Betelgeuse
      dereddened has 1.71; a blackbody's is 1.28. Hot stars come out bluer than a blackbody,
      as their visible continuum is.
    - **The gravities** (`GRAVITY` in the script): dwarfs 4.5; giants through the Gaia FGK
      benchmark giants (Heiter et al. 2015, Table 10), 0.5 at M to 2.85 at G; supergiants
      Levesque et al. 2005's log g 0 for M and 0.5 to 1 for K, then a chosen climb to 2 by
      6,600 K. The grid's lowest-gravity models break from the trend at 5,000 to 6,200 K, and
      the curves keep above them.
    - **Checked** at real stars' own temperatures and gravities, through Bessell's B, V and I
      against CALSPEC's Vega: the Sun's model B−V and V−I are 0.64 and 0.72 (measured 0.653,
      0.702), Arcturus's 1.27 and 1.30 (1.239, 1.22; it is metal-poor), Aldebaran's 1.47 and
      1.58 (1.538, 1.67).
    - Sizes the table has no kind for take the dwarfs': a dwarf's color barely moves with its
      gravity. Past the table it joins the blackbody: shifted as the hottest model is above
      12,000 K, mixed into it from 2,300 K down to 1,667 K, where the brown dwarfs' ramp
      begins. Lanes are the same kind's color at two thirds of the temperature (`laneColor`).
    - `uv run frontend/scripts/build-star-colors.py <download dir>` rebuilds the table (about
      230 spectra, 6 MB each, kept in that directory), then `npx vp fmt` it in `frontend/`.
    - A star known only to Gaia has no luminosity class, so it's colored as a dwarf at its
      model temperature. The Milky Way map's and the H–R diagram's stars
      still take `blackbodyColor` from BP − RP.
    - **Below about 3,600 K giants and supergiants are colored from real M giants**
      (`M_GIANTS`, `mGiantDeepening`, 2026-12-14, on the user's report that Stephenson
      2-18, at 3,200 K, looked like Arcturus). The models turn back toward yellow there (a
      giant's at 3,300 K is as pale as one at 4,300 K); real giants don't.
      - **What real giants do:** Gaia DR3 XP spectra of Hipparcos giants within 250 pc,
        through the same CIE functions, keep one color from M0 to M5 (the types' medians
        agree within 0.04 in green), then deepen at M6. TiO takes red light as well as green.
      - **How it's drawn:** below its kind's reddest model, a star keeps that model's color,
        deepened by how much real M giants deepen from that temperature to its own, at each
        type's temperature on the giants' scale, and never paler on the way. Supergiants take
        the giants' deepening: too few cool supergiants are measured for their own.
      - **The two join:** at the same B−V, a K or early M giant's spectrum and its model
        differ by at most 0.03 in green.
      - So Stephenson 2-18 is now drawn deeper than Betelgeuse (green 0.44 against 0.52),
        UY Sct barely deeper, and VY CMa, WOH G64 and the Garnet Star as Betelgeuse. Hotter
        stars and dwarfs are unchanged.
      - `uv run frontend/scripts/measure-xp-colors.py <download dir>` measures the table from
        the local database's SIMBAD and Hipparcos and ESA's archive (about 500 spectra of
        37 KB), with the carbon stars' below.
  - **A nearby star's measured B−V sets its color's temperature where none is published**
    (`colorTemperature` in `spectral.ts`, `nearbyBv` in `portrait.ts`, 2026-12-14): the
    temperature at which its kind's model has its Hipparcos B−V, so the portrait shows the
    color it was measured with. It comes before the spectral type, after a published
    temperature.
    - **Only where dust can't have reddened it:** within 70 pc by Hipparcos's own parallax at
      5 sigma or better (`UNREDDENED_PC`; Aumer & Binney 2009, Sect. 4.1, after Vergely et
      al. 1998 and Lallement et al. 2003; Holmberg et al. 2007 measure E(B−V) about 0.0065
      from 40 to 70 pc). And a B−V known to 0.05 (`MAX_BV_ERROR`, about 80 K for a K giant).
      A system's colors belong to neither star.
    - **Only on the curve's hot side:** below about 3,700 K the models' B−V flattens and turns
      back, so a B−V redder than that, or a star whose type puts it cooler, keeps its type's
      temperature. Real M dwarfs are redder in B−V than the models reach (1.33): within 70 pc
      the median is 1.415 at M0 and 1.57 at M4, so nearly all keep their type's.
      Carbon, S and late M stars keep their own colors; white dwarfs, brown dwarfs and
      Wolf-Rayet stars aren't placed.
    - About 11,600 Hipparcos stars are within 70 pc with such a B−V (2026-12-14). Arcturus's
      1.239 reads as about 4,300 K, against its type's 4,487 K and its measured 4,286 K.
  - **Stars with strong molecular bands aren't colored by temperature** (`molecularClass` in
    `spectral.ts`): carbon stars, S stars and M7 or later. Their C₂, CN, ZrO and TiO absorb
    blue and green, so a blackbody at their temperature looks orange like Betelgeuse's,
    while R Lep is deep red. (PHOENIX models no carbon-rich atmospheres, and late M stars
    are long-period variables, whose own colors are measured.)
    - **A carbon star is colored by its Gaia BP − RP** (`carbonColor`, 2026-12-14, on the
      user's report that R Lep looked red-tinted orange): as the Gaia DR3 XP spectra of the
      263 Hipparcos carbon stars look at that BP − RP, through the CIE functions, in bins of
      0.25 mag (`CARBON_BY_BP_RP`). DR4's BP and RP, else DR3's, both from one release.
      - **Why not Hipparcos:** its B−V for many carbon stars is a placeholder (error 0.51,
        equal to the V−I: R Lep, V Hya, RS Cyg, T Lyr), and from three bands
        `photometricColor` misses how steeply a carbon star's light rises past 600 nm. It
        drew R Lep with a green of 0.43; its spectrum gives 0.10, its BP − RP (3.31) 0.20.
      - **How well BP − RP predicts it:** two thirds of the stars lie within about 0.03 in
        green of their bin; R Lep is among the redder ones for its BP − RP.
      - Without BP and RP, the class's median spectrum: cool (C-N, N, C4 to C9) or warm
        (C-R, C-J, C-H, C0 to C3), which is about as red as an M giant.
    - **S and late M stars take their own Hipparcos B−V and V−I** (`photometricColor`): the
      B, V and I fluxes, a spectrum interpolated through them, then the CIE 1931 color
      matching functions. A blackbody's own colors give its color back, each linear channel
      within 0.07 from 2,500 to 10,000 K. Without them, the class's median colors
      (`CLASS_COLORS`, Hipparcos stars within 1 kpc, measured 2026-12-01).
      - **Not changed yet:** their XP spectra say three bands draw them too red (late M
        stars' median green 0.37 against 0.32, S stars' 0.53 against 0.46), as for M giants,
        where the I band, past TiO's bands, overstates the red.
    - A system's colors belong to no single star, so a star drawn with a companion takes its
      class's colors.
    - The caption names the colors used (BP and RP, or B−V and V−I), or the class whose colors
      they are.
  - The Sun is in no catalog the API reads a spectral type or temperature from, so it is drawn
    from reference values (`SUN` in `portrait.ts`: NASA's G2V, the IAU's 5772 K), which its
    caption cites. A catalog's own value, should one appear, takes precedence.
  - Gate it on the canonical type, not SIMBAD's: SIMBAD files planets under `*`, and M31 carries
    a stray `*`.
  - A star's size class comes from its spectral type's luminosity class, else its SIMBAD types
    (`SIZE_BY_TYPE`): the main type, then a secondary one, then a main candidate type.
    Stephenson 2-18 has no spectral type and is `s?r`, so it's drawn and titled as "a
    supergiant candidate". A candidate type otherwise counts only for a black hole (`BH?`).
  - **Starspots are drawn and named only on a star under 6,300 K** (`SPOTS_BELOW`), or one with
    no temperature: SIMBAD's rotating and BY Draconis variables (`Ro*`, `BY*`) include hot
    stars (Achernar, Naos), which have no convective surface to spot. A `multiple_star` with
    no more said of it is "a multiple star", not "a star" (Mizar).
  - The shaders center the picture on `uFrame`, the free area.
  - **A portrait renders as sharp as the GPU allows** (`resolution.ts`, 2026-12-14, after the
    user found it blurry on 1440p and 4K screens). Before, every portrait rendered at most
    1.15 million pixels (`BASE_PIXELS`), which those screens stretched 1.7 to 2.7 times.
    - **It measures:** `ResolutionGovernor` sets the pixels so a frame takes about a quarter
      of the GPU's time at its frame rate (`GPU_SHARE`: 8.3 ms at 30 fps, 4.2 ms for the
      scale chain's 60), leaving three quarters of each frame free. It steps at most once a
      second, and a step down closes what it left for 30 s.
      - **The share is the user's call** (2026-12-14): slow devices are to be the exception,
        and a soft portrait reads as low quality to instructors and students. It was an
        eighth, which left an M1's or an Iris Xe's GPU (about 2.3 to 2.8 ms a million pixels,
        estimated from their throughput, not measured) under half a Retina or 1440p laptop
        screen; a quarter gives them about 80%.
      - **Timed on the GPU** where the browser can (`gpuTimer`,
        `EXT_disjoint_timer_query_webgl2`: Chrome and Edge).
      - **Timed by waiting** where it can't (`waitTimer`: Safari, Firefox). Four times a second
        it reads one pixel back to wait for the GPU, times an empty wait, then the frame's wait,
        less the empty one. Against Chrome's GPU timer on 2026-12-14: 1.0 ms for 1.13, 1.4
        for 1.49 (the empty trip is about 0.6 ms). In the running loop its readings are
        noisier and higher, since it also counts the browser's own drawing. Before it, those
        browsers stayed at twice the old canvas, about 57% of a MacBook's screen.
    - **Its range** (`pixelRange`): never fewer pixels than before (`base`); it starts at
      twice that (`start`), which the shader, half as costly since, shades in the same time;
      the screen's own (`native`), up to 2 canvas pixels per CSS pixel and a 4K screen's 8.3
      million.
    - **Then exactly twice the screen's pixels each way** (`top`, decided by the user on
      2026-12-14), where the screen's own aren't capped and that stays within 16 million
      (`MAX_SUPERSAMPLED`): a 1440p frame, not a 4K one. Nothing between the screen's own and
      2×: Chrome scales a canvas down by exactly 2 as a clean average, but at 3 it aliases and
      at an uneven factor it blurs. It steps there only from the screen's own pixels, once
      measured, and only where a 2× frame would take 85% of the budget (`AIM`); from 2× it
      steps straight back to the screen's own. A canvas the browser refuses (a drawing buffer
      smaller than asked; Chrome's limit is about 33.5 million) turns 2× off.
      - **Why 2× and no more** (measured at 1440p on 2026-12-14, against a 3× render averaged
        3 × 3, the shader's time frozen): the error fell from 5.7 at the screen's own to 1.9
        at 2× and 3× alike; 3× also aliased (its fine contrast 14 against the reference's
        10) and took 7.4 ms against 3.4.
    - **Memory:** the canvas has no depth, alpha or multisampling, so it takes 8 to 12 bytes a
      pixel in its two or three buffers: 27 to 40 MB at 1440p, 66 to 100 MB at 4K, 107 to
      160 MB at 1440p's 2×.
    - **`?perf` shows what it costs** over the portrait, the size comparison and the scale
      chain (`perf.ts`, `PerfReadout.tsx`): the GPU time a frame takes against its budget and
      how it was timed, the canvas against the screen, why there's no 2×, the last step, and
      the canvas's memory. `?perf=wait` times frames by waiting on Chrome, to see what Safari
      and Firefox get. For reading a school laptop's numbers off its screen.
    - **Only sharper, not different:** what's chosen by size on screen is set in the old
      canvas's pixels (`uScale`): the sky's stars (same places, same sizes), a star's
      surface detail and its point-like look, spikes. The surface's finer octaves do follow
      the real pixels: that's the added detail.
    - Measured on an RTX 3070 (2026-12-14), with the user's own browser sharing the GPU: at
      1440p, VY CMa and the Sun climb to 2× (5120 × 2606) within about 3 s, taking 4 to 7.5
      ms a frame, and the size comparison 4.8; the scale chain stays at the screen's own
      (1.6 to 2.3 ms of its 4.2); a 4K frame whole takes 1.9 ms. The black hole keeps its
      fixed 70%.
    - **A portrait scrolled out of view isn't drawn** (`startRenderLoop` in `lib/canvas.ts`),
      nor in a hidden tab.
    - **A removed portrait frees its WebGL context at once** (`freeRemoved` in
      `lib/canvas.ts`, 2026-12-18), as the size comparison's drawing does. A browser holds only so many (Chrome about 16), then
      drops the oldest. The Milky Way map draws a portrait for each pick, so the one
      dropped would be the map's own. 26 picks in a row lost none.
    - **A canvas is sized as it's laid out** (`layoutSize` in `lib/canvas.ts`), not by
      `getBoundingClientRect`: in a dialog still growing from nothing, that gives no size, and
      no ResizeObserver tells of the growth.
    - **A resized portrait is drawn again in the same frame** (`remeasure` in `runScene`,
      2026-12-18). Resizing a canvas clears it, and the loop's next frame can be 33 ms off, so
      what's under the star flashed through.
  - **A star can be turned by hand** (`turning.ts`, `Grip` in `renderer.ts`, 2026-12-18, on
    the user's request): dragging anywhere on the portrait turns it, in the lookup, on the
    Milky Way map's star card and in its close-up alike, since all draw `PortraitCanvas`.
    - **Held, its spin stops.** Let go, it glides on if it was flicked, and the spin eases
      back in over 1.5 s about the star's own axis, at whatever tilt the drag left it. At the
      middle of the disk the surface follows the pointer; a star under 80 px in radius turns
      as one of 80 would (`GRIP_MIN`).
    - **In a pair,** the star nearest the pointer turns. The two stop orbiting while it's held,
      so it stays under the pointer.
    - **A neutron star** turns its beams and field lines. A black hole doesn't turn: its light
      paths are traced once for one viewing angle.
    - The shader takes each star's turn as a matrix (`uTurn`), which `Turning` works out from
      the spin and the drags. The size comparison and the scale chain use it too, undragged; a
      planet still turns in the shader (`uSpin`).
    - It draws at 60 frames a second while held or gliding (`GRIP_FPS`), 30 otherwise. With
      reduced motion it doesn't glide or spin, and each move of a drag draws a frame.
    - On a phone a sideways swipe turns it, and one up or down scrolls the page, but in full
      screen and the map's dialog every way turns it (`overPage`).
    - The corona, the flames and a flare are drawn around the disk as seen, so they don't
      turn with the surface.
    - **Not built yet:** portraits of planets in the lookup, to be turned the same way (the
      size comparison's planet shader draws them).
  - Their noise is read from a small 3D texture (`noiseTexture` in `renderer.ts`), one fetch
    per octave rather than hashing each lattice point. Each octave fades out by its size on
    screen, so fine detail never shimmers. The pattern is fixed to the sphere, so resizing
    never changes it.
  - **Every texture is read at an explicit level** (`textureLod`, in `noise4` too). Chrome
    and Edge on Windows (ANGLE) run any branch holding a `texture()` read at every pixel, so
    the surface was computed off the disk as well. Reading the noise at its one level halved
    a star's cost on 2026-12-14, to 0.45 ms a frame at 1280 × 900 on an RTX 3070, from 0.9.
    `shaders.test.ts` refuses `texture(` in the portrait shaders.
  - **A star's surface burns** (`photosphere` and `plasma` in `shaders.ts`, 2026-12-14,
    after the look of Elite Dangerous's stars, which the user named; built on general
    qualities, not their shader). It draws turbulent convection:
    - a flow as wide as the star's largest cells (`gran`) bends everything, slowly;
    - where those cells well up, gas burns in regions that break into sparks at their
      edges, brightest at their cores; where they sink, it is quiet, deeper and only mottled;
    - eddies, octaves each half the last's size and turning over 1.4 times faster (up to a
      limit), give the burning gas its fine structure, and their ridges veins. They follow
      only a third of the flow: all of it stretched them into streaks;
    - **the burning gas crackles** (`sparks`, 2026-12-14, on the user's request for finer
      fire on large screens): the smallest eddies again, weighted more (0.88 an octave, not
      0.74), give bright grains and dark pits down to the finest drawn, as the reference's
      burning regions have. Up to 9 octaves, each faded out by its size on screen, so a
      sharper render shows finer fire.

    **Detail never brightens it:** burning gas is `exp(k·eddies)`, whose mean grows with the
    eddies' variance, so the sparks' variance, and what a sharper render adds, are taken back
    out (`spread`, by the noise's measured variance, `NOISE_VARIANCE`). Without it every disk
    paled a little at full 1440p (VY CMa's green 0.44 against 0.43, Rigel's red 0.41
    against 0.40).

    No cells and no hard threshold: the user found granules showing only mid-disk (they
    faded toward the limb) odd, and flat bright patches read as splotches, not fire. A
    supergiant's burning gas gathers in regions with wide quiet stretches between, at a
    strong contrast; a dwarf's is spread finer, more of it in veins, at a weaker contrast
    (`dwarf`, `smoothstep(3, 8, gran)`), since its convection is weaker, and so the Sun
    doesn't clip to flat white.
    - **Its color stays the star's:** heat 1 is `rich`, the star's color deepened by how
      strongly convection marks it (`pow(col, 1 + 0.45 · marked)`); cooler gas sinks toward
      the lanes' color (`laneColor`); hotter gas burns through yellow toward white, per
      channel, as an exposure would (`1 − e^(−c·heat)`). Saturation only falls as heat
      rises: where it rose again past heat 1, every burning region had a pale rim.
    - **Checked against the model colors** on 2026-12-14: each disk's mean hue (linear,
      inside 0.9 of its radius) was within about 0.03 of its color in green, and a little
      lower in blue, as limb darkening makes every disk (Betelgeuse 0.38 against 0.41, VY CMa
      0.42 against 0.45, Arcturus 0.56 against 0.57, Rigel the same). With the sparks, at
      full 1440p: Betelgeuse 0.41, VY CMa 0.43, Arcturus 0.59, the Sun 0.83 against 0.87;
      Rigel at 1600 × 1000 within 0.01 of before, and the same at the old cap and full.
    - **How strongly convection marks it** (`uConvect`, `convectionOf` in `renderer.ts`) is
      by size, from a supergiant's 1 to a dwarf's 0.6, and fades by about two thirds from
      6,500 to 9,000 K, where a star's outer layers carry their energy as radiation. Brown
      dwarfs keep their cloud bands.
    - **The lanes of the coolest stars** are their own color squared: below the reddest point
      of a kind's model colors, two thirds of the temperature turned paler, not redder.
    - The surface costs what the granules before it did (about 0.9 ms a frame with
      `texture()` reads); with the explicit levels, half that. The sparks and the further
      octaves cost nothing measurable at 1280 × 900.
  - Other objects get `PanelPage`.
- **System viewer** (`/apps/system`, and each system's page, `/systems/trappist-1?compare=…`:
  see Search engines). It calls `/system`, then `/solutions` for each planet and host star
  in parallel, and draws the orbits from the composite values in the viewport.
  - The diagram's scale and play controls sit in the card (`OrbitControls`), with a
    switcher when several hosts have planets. The selected planet's section follows them.
  - The API publishes neither where a planet is on its orbit nor which way the orbit points, so
    the diagram labels both as illustrative.
  - `compare` names the body whose parameter sets are compared; changing it doesn't reload the
    data (`shouldReload: false`).
  - **The habitable zone** (2026-12-13, phase 2 of the habitable zone plan; `zone.ts`,
    `HabitableZone.tsx`, `main-sequence.ts`, `useSolarSystem.ts`, `search.ts`). **Its look
    is provisional:** the labs' design is being reworked. It uses the overlay primitives and
    one color, `--color-habitable` in `styles.css`; the logic is in `zone.ts`, apart from it.
    - **Drawn on every system page,** under the orbits: the optimistic zone, with the
      conservative inside it, by `habitableZone` from `@arcosmos/astronomy`. The host's
      luminosity and temperature are the archive's (`log_luminosity`), else the first listed
      (the Sun's nominal luminosity, in W).
      - A host outside 2600 to 7200 K gets the nearest end's zone, with a notice.
      - No zone is drawn for planets orbiting a multiple star's center, nor for a host with no
        luminosity, and the panel says why.
    - **A planet's place is by L/a²** (`planetPlace`), with where its eccentric orbit swings
      between. Its card shows the archive's insolation too where the two differ by more than
      20% (`INSOLATION_TOLERANCE`).
    - **A what-if star:** a slider puts a main-sequence star in the host's place, F1 V to
      M7.5 V. The values are Pecaut & Mamajek 2013's table (`MAIN_SEQUENCE`), only the types
      inside the model's range.
      - The zone moves, and the planets keep their orbits: the drawing keeps the host's own
        reach.
      - The log scale runs linear inside its innermost distance, so a zone closer in than
        every orbit is still drawn. The panel says when the zone lies inside the innermost
        orbit, or beyond the drawing.
    - **The Sun's planets** can be drawn over any other system, dashed, at the same scale.
      - They come from `GET /objects/Sun/system`, asked for when first shown
        (`viewSolarSystem`).
      - Drawn: those inside the drawing, and the next one out, so TRAPPIST-1 gets Mercury
        alone.
    - **The drawing** reaches the planets' farthest points and the host's zone. The default
      scale counts the zone and the Sun's planets.
    - **The URL keeps the view:** `zone=false`, `sun=true` and `star=K5V` sit beside
      `compare`. They are kept through the 301s and left out of the canonical.
    - **The page names the zone:** its title and description name the planets in the
      conservative zone (`zoneSummaryOf`). Its notes below the frame say what's drawn, from
      what, and what the model leaves out, in the server's HTML.
  - **It runs a lab's activity when a page hands it one** (`SystemView`'s `lab`, an
    `HzLab`: the habitable zone lab's system steps; see Classroom), in the labs' frame
    (`LabActivity`), not a Viewport.
    - The diagram fills the frame. The step's card holds the step, then whose system it is,
      the notices, the viewer's controls, a search (`LabFind`) and the planet picked.
      Nothing is below the frame.
    - The zone's controls show only for a step that sets `controls`, and the zone's facts
      (the host's luminosity and temperature, both zones' edges: `zoneFactsOf`) only for one
      that sets `facts`.
    - **A task step marks planets:** each click on the diagram marks or unmarks one
      (`marked` on `OrbitDiagram`, ringed), and the situation lists them in the order
      marked, beside every drawn planet's place.
- **Habitable zone chart** (`/apps/habitable-zone?q=…&sizes=…&calcr=true&calc=hide&method=…&ly=…&sel=…&masses=true`,
  `components/apps/hz/`, `server/habitable-zone.ts`; built 2026-12-13, phase 3 of the
  habitable zone plan). Every archive planet with a published starlight and star
  temperature (5,821 of 6,464), across by starlight (log, more to the left) and up by its
  star's temperature, over the zone. **Its look is provisional,** as the system viewer's
  zone is: the labs' design is being reworked.
  - **Data.** It loads `GET /exoplanets/all` once (`planets.ts`), through its own relay at
    `/apps/habitable-zone/planets.arrow` and the app label `habitable-zone`, and keeps it as
    typed arrays (`placePlanets` in `chart.ts`). A starlight or temperature that is a limit
    isn't plotted.
  - **The zone is the package's** (`habitableZoneFlux`, `habitableZonePlace`), so a count here
    and a ring in the system viewer agree. The band is drawn only over the model's 2600 to
    7200 K, conservative inside optimistic; "Other masses" (`masses=true`) adds the runaway
    greenhouse edge for 0.1 and 5 M⊕, dashed. A planet whose star lies outside is placed by
    the nearest end's edges, counted, and its card says so.
  - **Sizes** by the radius a paper measured: rocky to 1.6 R⊕, giant above 6, between them
    (`sizeOfRadius`). A radius the archive calculated from the mass counts as no measured
    radius unless `calcr=true`, and is drawn hollow either way. Points are colored by the size
    the filters count, so hiding a size hides every point of its color.
  - **Filters** (all in the URL): sizes, calculated radii, `calc=hide` (only papers'
    starlight), discovery method, distance from the Sun (`ly`), by the host's derived distance.
  - **The Sun's planets** are marked from `GET /objects/Sun/system`, at L / a² with the Sun's
    nominal luminosity and temperature (`solar.ts`), so Earth sits at 1.
  - **A search** (`q`) asks `GET /objects/{q}/system`: a star's planets are ringed and listed
    with their zones, and a planet named is picked too. Only `q` reaches the server.
  - **A picked planet's card** gives its starlight, star temperature and radius as
    published, with errors, its star's derived distance, its place by both zones, and L / a²
    where it differs from the archive's starlight by more than 20%. It gives the archive's
    distance too where the two differ by more than 5% (`DISTANCE_TOLERANCE`). Its papers come from `GET /objects/{id}` and its
    star's, asked for on the pick (`usePapers.ts`). The archive keeps a star's values per
    planet, and the star's record is its first planet's row, so a temperature from another
    row is named as such. It links to the system viewer, the object's page and the size
    comparison beside Earth (a measured radius only).
  - **Box selection** (Shift + drag, B, or the button; `sel` as starlight and temperature)
    counts the planets by size and zone, and downloads them as CSV (`export.ts`): values as
    published, each planet's place, whether its star lies outside the model, and both distances.
  - **Controls:** drag pans, scrolling, pinch and double click zoom, 0 shows the zone's
    window, A every planet, a click picks (one of the Sun's planets first), Escape clears.
    Names give way where another name is (`drawMarks` in `draw.ts`).
  - Its page is one canonical, `/apps/habitable-zone`, titled for a search's object
    ("TRAPPIST-1 and the habitable zone"); its share image is `habitable-zone.jpg`.
  - **It runs a lab's activity in the labs' frame** (`HzView`'s `lab`, an `HzLab`;
    `LabActivity`). The step's card holds the step, then only the search's own notices,
    the counts only for a step that sets `facts`, the filters only for one that sets
    `controls`, a search, the chart's buttons and what's picked. The box tool is a
    `LabTool` a select task offers. Its own page points to the lab (`LAB_IDS`).
  - **Not built yet:** Gaia DR4's exoplanet candidates on the chart, and a planet's swing on
    an eccentric orbit.
- **Batch resolver** (`/apps/resolve`). Its state lives in the page, not the URL, since a list
  doesn't fit in one:
  - It sends a pasted list of up to 500 lines as batches of 100, one `POST /objects/resolve`
    call each, and shows rows as each batch returns.
  - Blank lines are skipped, and each row keeps its line number.
  - An ambiguous line lists its candidates. Choosing one resolves that candidate's id. Each
    line takes one choice at a time, lines don't wait for each other, and retrying failed
    lines waits for every choice, since a retry drops what's still on its way.
  - Its exports (CSV, JSON, a table to paste) hold every line. Number cells are written in full,
    and text cells that a spreadsheet would read as a formula start with an apostrophe.
  - Its object links open in a new tab, so the results survive.
  - It is built on `AppShell` (`AppLayout.tsx`): a list isn't a visual, so it doesn't use the
    viewport.
- **Milky Way map** (`/apps/milky-way`) is a 3D viewer of
  the whole Gaia catalog, streamed in level-of-detail nodes. It began on 2026-11-25 as a copy of
  the stellar neighborhood, and took its place on 2026-12-19.
  - **The stellar neighborhood is gone** (the user's decision, 2026-12-19). It was a 3D map at
    `/apps/neighborhood` of the nearby-stars table alone, around any of its stars: a sphere of up
    to 100 ly, or every star at once.
    - **What it answered, "what's near this star?", is now a table on each star's page** (Object
      lookup, above), with each neighbor's planets.
    - **Its addresses move with a 301** (`routes/apps/neighborhood.ts`, not a page): the app's to
      this map, a search's (`?q=Vega`) to that star's page at `#nearest-stars`, and one that
      names nothing to the lookup, which says why.
    - **What it had that this map doesn't,** left out on purpose: the faint nearest stars, red
      dwarfs mostly, which are past this map's cutoff; a map around another star; and only the
      stars with planets.
    - **What other apps used of it is in `components/apps/nearby/`:** the nearby-stars table's
      rows and reader (`allStars.ts`), a star's name, key and color (`stars.ts`, `names.ts`), and
      its place around the Sun (`space.ts`).
    - The requests dataset has its label, `neighborhood`, until the old rows age out.
  - **It was called Gaia until 2026-12-19,** at `/apps/gaia`, which moves here with a 301 and
    keeps its search (`routes/apps/gaia.ts`). The user renamed it because it isn't Gaia alone:
    the bright stars are placed from Hipparcos and papers, the nearest come from CNS5 and GCNS,
    and Bailer-Jones's DR4 distances may replace today's once they're out.
    - Readers see "Milky Way map" wherever the app is named, and "Gaia" where the catalog is:
      the caption's star count ("Gaia DR4, out to 65,000 light-years"), the notes, the credits.
    - **The code keeps the old name:** `components/apps/gaia/`, `server/gaia.ts`, its comments
      ("the Gaia viewer") and the octree's address. Its route is `routes/apps/milky-way.tsx`.
    - **Its app label is `milky-way`**, and was `gaia` before: the requests dataset has both
      until the old rows age out (three months).
    - **A star's page links it wherever the map has the star** (`isOnMap` in `gaia/onMap.ts`,
      2026-12-19, on the user's request): a star or star system with a Gaia DR3 or DR4 id, one
      of the sky's brightest from Hipparcos, or a nearby star with a Hipparcos record. Before,
      only a Gaia id counted, so Betelgeuse and Vega had no link. Mizar still has none: its
      Hipparcos record is Mizar A's too, so it is linked to neither.
    - Its title gives the octree's star count (`STARS` in the route), which a new build
      changes.
  - **Three canvases share one camera,** back to front: the Milky Way (`galaxy/`), the stars
    (`starlayer/`, both WebGL2), and a 2D canvas (`drawMap` in `map.ts`) with the rings, the names,
    the measurement and the Galaxy's labels. Only the 2D canvas takes input.
    - The Sun is the origin, and each star sits at the API's `distance_from_sun`, turned to face
      the galactic plane (`nearby/space.ts`).
    - Colors (BP − RP as a main-sequence temperature) and sizes (absolute G) are only a picture.
  - **The camera** (`camera.ts`) orbits a focus point the reader can move anywhere, with up kept
    toward the north galactic pole. Every canvas draws from it (`frameOf`).
    - Dragging with a mouse turns it. Scrolling zooms about the middle of the view, the focus,
      wherever the cursor is.
    - Right-drag lifts and lowers the focus along the galactic pole, up as E, down as Q
      (`liftBy`); it ignores sideways motion.
    - W A S D move the focus along the galactic plane, Q and E down and up, Shift faster. The
      arrow keys turn.
    - Double-clicking or double-tapping a star, or Enter with one picked, flies to orbit it.
    - Flights (to a star, reset, the Milky Way) follow van Wijk and Nuij's zoom-and-pan path
      (`flight`), which pulls back to cross a long way. `camera.test.ts` pins the zoom, pan and
      flight geometry.
    - The Milky Way button flies the focus to the galactic center and back.
  - **On a touch screen it moves as a phone's map does** (2026-12-06, `StarMap.tsx`,
    `camera.ts`). One finger turning the camera, as a mouse does, made the Milky Way hard to
    cross on a phone, and the pan moved the focus across the screen, so a drag up lifted it off
    the disk.
    - **One finger drags the plane level with the focus** (`dragPlane`): the point of it
      touched stays under the finger.
      - It moves at most 4 times a pan's rate (`DRAG_RATE_MAX`), since toward the horizon a
        pixel spans kiloparsecs. From the Milky Way view, all but the top sixth of a portrait
        phone holds the point.
      - Above the horizon it moves the way the finger goes, at that rate.
      - Shift-drag with a mouse does the same.
    - **A flick glides on** (`coast`), slowing by e every 325 ms, from at most 1.2 px/ms, so
      a hard flick glides about 390 px of drag.
    - **Two fingers are a tilt or a move, decided once one has moved 10 px** (`TwoFingers`).
      - Sliding up or down together, side by side, tilts.
      - Otherwise their middle drags the plane and their spread zooms about it, holding the
        plane's point there (`zoomOnPlane`, so the focus stays on its plane). Their twist
        turns the camera about that point once past 10° (`twistAbout`, `pivotAt`).
    - **Taps:** a two-finger tap zooms out twice. A double tap (or double click) flies to the
      star there, as before, and on empty space now zooms in twice.
    - **The ? popover lists the gestures** where the main pointer is a finger, and the keys
      otherwise.
    - **Checked in headless Chrome as a 390 × 844 phone** (2026-12-06), with touch events and
      the camera read back. From the Milky Way view:
      - the point dragged and the point between pinching or twisting fingers stayed within
        0.01 px;
      - a twist of 40° turned the camera 30°;
      - sliding two fingers 80 px tilted it 0.6 rad;
      - the taps zoomed by 2.
  - **No interface** (H, or its button): the map draws only the stars and the sky, with no
    rings, names, measurement or Galaxy labels (the scene's `bare`). Dragging and the keys still
    move. A tap or click (rather than a pick), H or Escape brings it back.
  - **The map has no focus ring** (decided by the user on 2026-12-07): it framed the whole
    app whenever the map had focus, and the map is the only thing on the page to focus.
  - **Always around the Sun.** The map's own stars are the nearby-stars catalogs'
    within 20 ly (`OWN_RADIUS` in `routes/apps/milky-way.tsx`), for their names and planets, and
    the sky's brightest stars from Hipparcos (below). The Gaia field draws every other star.
    - `?q=` and the search box only fly to a star and pick it (`find` in `GaiaView.tsx`).
    - **No examples menu** (decided by the user on 2026-12-06). The examples (`EXAMPLES` in
      `routes/apps/milky-way.tsx`) show only on the page that says why the map can't be drawn.
    - A searched star beyond the 20 ly gets its own row: `GET /sky/nearby` with a 0.001 pc
      sphere at its place. It's then drawn as one of the map's own, so a star Gaia lacks
      (Vega) shows too.
    - **Beyond the nearby-stars catalogs** (their `outside_coverage`), the search finds the
      star among the brightest stars (below), else in the field (`findInField`). That covers
      anything `GET /objects/{q}` resolves that is one of those or has a source in the
      octree's release: names, HIP, 2MASS and other SIMBAD ids, and Gaia designations. A
      planet stands for its host. In the field, the search:
      1. takes the source from the object's `gaia_dr4` (or `gaia_dr3`) designation;
      2. reads its record (`GET /catalogs/gaia-dr4/records/{id}`) and works out where the
         octree's build placed it (`field/place.ts`, the rules of `gaia_slice.py`, held by
         `place.test.ts`);
      3. reads the ids of the nodes around that place, those whose absolute G range holds
         the star's first, until its id turns up (`FieldLoader.find`, usually one file);
      4. flies there and picks it as a click would, through `StarMap`'s `locator`.

      Where it can't, a notice says why: no source in the release (a galaxy), or a source the
      build couldn't place (no 5-sigma parallax and no GSP-Phot distance, or past the
      octree's reach), after why Hipparcos can't place it for one of the brightest (Alnilam).
      Without a field, the nearby search's own message stands.
      Checked in headless Chrome on 2026-12-04: Erakis by name, HIP 107259 and its 2MASS
      id, Kepler-22 b (its host), and a Gaia-only DR4 star placed by GSP-Phot at 18.8 kpc.
  - **The sky's brightest stars come from Hipparcos** (`bright.ts`): Gaia lacks nearly
    every star brighter than Hp 2 and many to Hp 3, since they saturate its detectors.
    - The page's loader asks `GET /stars/bright?hp_mag_max=3 mag` (165 stars) with the nearby
      stars (`viewGaia`), so the field hides Gaia's copies from its first node.
    - Each is one of the map's own stars, key `hip:<n>`, at the API's `distance_from_sun`,
      the distance its object page gives (Hipparcos's parallax only for a star with no
      object). A star the API gives no distance isn't placed, and says why (`noDistance`).
      Drawn by the API's
      `gaia_estimate` of its absolute G and BP − RP (white where it gives no BP − RP).
    - One whose row in the nearby-stars table the map draws (`nearby_star`) is left to that
      row, and a bright pick turns into that row's once it loads (searching Vega).
    - **Gaia's copies are hidden along sightlines** (`FieldSightline`, `hideAlong` in
      `field/loader.ts`): any field star within 90" of the star and no fainter than its
      estimated G + 1.5, wherever Gaia placed it. Hipparcos is at J1991.25 and DR4 at J2017.5,
      and Arcturus moves 60" in between. No ids are read. Only nodes whose cube comes near a
      sightline and could hold a star that bright are checked (`sightlinesThrough`): 11 of
      the DR4 octree's 100,331.
    - Measured on the DR4 octree on 2026-12-04: 103 of the 163 placed have a Gaia copy, each
      within 10" and about 0.1 mag of the estimate, and all are hidden. Two pairs Hipparcos
      measured as one star (Acamar, β Mus) hide both stars. A companion more than 1.5 mag
      fainter stays (Izar B, γ2 And, Mizar B).
    - **Search** (`findInField`) tries them before the field, by the object, else by a HIP
      number the object lists: HIP 65378 names both Mizar and Mizar A, so its row
      is linked to neither. Found, one is flown to and picked; one that can't be placed says
      why, and the field is tried.
    - Picked, its card (`brightStarInfo` in `pick/brightStar.tsx`) gives Hipparcos's values as
      published and the estimates rounded. Its distance names its source on hover, and a
      note says when it isn't Hipparcos's parallax.
    - Checked in headless Chrome on 2026-12-04: Antares, Rigel, Betelgeuse and Mizar by
      name, Alnilam's notice, Vega as its nearby row, and a click on Rigel.
  - **Every app's interface began here** (2026-12-18, `GaiaInterface.tsx`). The user found the
    old inspector's account of a star disorganized and its buttons too small, and chose the
    "Star card" direction (B) from the Claude Design canvas
    [Gaia viewer: interface overhaul](https://claude.ai/artifact/A6GVy2HKyLCPkh5L9QSwAh), for
    the weight it gives a star. The same day they had the other apps take it. The engine (map,
    field, camera) wasn't to change, and didn't. What is this app's own:
    - **Notices** go under the search box, over the sky.
    - **Nothing picked,** a caption on the sky says how many stars the field holds and draws
      (`FieldCaption`), and how far out. It subscribes to the field's status itself.
    - **No examples menu,** and full screen alone in its corner (both the user's, 2026-12-06).
    - **The dock** holds the map's own buttons, the ? popover and the API calls. `StarMap` gives
      each button its word (`data-label`), hidden unless the dock shows it. The scale lab's
      finale draws the same buttons, as icons alone.
    - **Below `lg` the dock is a strip down the right,** with no zoom buttons (pinching and
      scrolling zoom), and Hide, ? and the API calls under "More tools".
    - **The sky's credit** is the interface's (`credit={false}` on `StarMap`).
    - **I hides the card,** and the next pick brings it back. × or Escape clears the pick.
  - **A picked star gets a card** (`StarCard.tsx`), the same for every kind of pick:
    `nearbyStarInfo`, `brightStarInfo` (`pick/`), `foundStarInfo` (`StarDetails.tsx`) and
    `fieldStarInfo` (`FieldStarDetails.tsx`) each give a `StarInfo` (`pick/starInfo.tsx`). From
    the top:
    - **its portrait,** as its lookup page draws it, unless its type is an estimate (below).
      `hero.ts` frames it: a giant is drawn larger than a dwarf, and it sinks into the card.
      Until it loads, and for a star the API doesn't know, a point of light in the star's own
      color stands there;
    - its name, what it is (the portrait's title, or an estimate, below), its designation,
      and its distance in light-years;
    - **its buttons, each an icon over a word** (`Actions`): Up close, Measure, its planets
      (the system viewer), Beside the Sun (for a star with a radius, below) and Full page. Only
      those that apply show. Up close and Beside the Sun open in a dialog over the map (below);
    - **its inside keeps the card's width, scrollbar or not** (`CardScroll` in
      `viewport/card.tsx`, 2026-12-18): the scrollbar lies over its margin. "All values" needs
      one where "Key values" doesn't, and narrowing for it resized the portrait, so the star
      flashed on each change of tab. Any card that scrolls uses it;
    - **tabs:** Key values, All values and Notes. The notes are its cautions: a poor
      parallax, a model distance, RUWE, ESA's flags, Hipparcos's estimates.

    Below `md` it's a sheet across the bottom, at most 46% of the frame, with the portrait as
    a thumbnail. So a phone's map is covered only once a star is picked (on 2026-12-07 the
    user had the panel start closed there). On a wider screen a short window shrinks the
    portrait, so the key values still fit.
  - **A star with no published type gets an estimated one,** "Likely a red giant" with an
    "Estimate" badge, a note and a "Type (estimate)" row, and its portrait is drawn by it, up
    close too: the lookup page's own (`portraitWithEstimate`; Object lookup, above). It's
    worked out from the object, so it waits for that to arrive, and a nearby-stars row with
    no object gets none.
  - **All values lists a star's aliases** (`pick/aliases.ts`, 2026-12-18, on the user's request):
    at most 5 (`MAX_ALIASES`), with a link to all of them on its page. Rigel has 56.
    - **In order:** up to two proper names, then one each of Bayer or Flamsteed, HIP, HD, GJ,
      Gaia (DR4 before DR3), HR, variable star, KIC, TYC, 2MASS, SAO and TIC.
    - **Left out:** what the title already says or only respells, and Gaia DR1's ids
      (SIMBAD's `gaia`). The archive's host names are all `name`, so one that is another
      catalog's designation goes by how it's written.
    - They come with the portrait's answer, so a pick costs nothing more.
  - **Key values are shortened to read at a glance; All values has each in full.** An error is
    cut to two significant digits, and a value longer than 10 characters is rounded to its
    error (`published` in `pick/starInfo.tsx`): CNS5 gives Vega's magnitude 17 digits. A derived
    value is rounded to its uncertainty. Hovering any of them gives it as published, or as
    computed.
  - **Measuring** (`measure` and `pick` in `GaiaView.tsx`, `pick/MeasureBox.tsx`):
    every click is for the other star until it's done or canceled. The map's own
    nearby-stars rows can be measured to, and the Sun. Any other star says it's too far out
    and keeps the pick and the measuring.
  - **The page below the map has only the rules for every star** (decided by the user on
    2026-12-06: nobody scrolls past the map). That is `MapNotes.tsx`: what's drawn, the
    streaming cutoff, distances and how sure they are, how the card prints values, how it
    estimates a type, what may be matched wrongly, the sky behind, and the catalogs with
    their licenses and citations.
  - **A pick can be seen up close** (`CloseUp.tsx`, 2026-12-17, on the user's request): "Up
    close" on the card of every pick with an object opens a dialog nearly the window's size
    with the star's portrait, the card's own whole (`PortraitCanvas`, `portraitOf`).
    - A button, never a click on the map, which picks and measures.
    - The card's portrait and the dialog's share one answer (`useCloseUp`): `starCloseUp`
      (`server/gaia.ts`) asks for `GET /objects/{id}` and its `/classifications` on each pick,
      and both join the app's API calls. Opening the dialog asks again after an error.
    - A `ViewportScope` gives the portrait the space its caption card leaves (a column on the
      left, or a band across the bottom on a phone), and the caption's tooltips portal into
      the dialog. In full screen the dialog opens inside the frame.
    - Not in the URL: a pick isn't either, and the star's own page ("Full page") is its
      address.
    - Not yet: planets or the system, a flight in to the star.
  - **"Beside the Sun" opens in the same dialog** (`BesideSun.tsx`, 2026-12-18, on the user's
    request: before, it left for the size comparison). Both are a `StageDialog`
    (`StageDialog.tsx`), a drawing with a caption card over it, so they open, close and lay out
    alike.
    - It's the size comparison's own drawing (`SizeCanvas`, `outcomeOf`, the same seed), the Sun
      on the left, with its zoom bar. "Full comparison" leads to the pair's page.
    - Drawn from what the pick has asked for: for a star with the button, `useCloseUp` asks for
      the Sun's object and classifications too, once a visit.
    - **Only a star the comparison can draw has the button,** here and on the H–R diagram
      (2026-12-19, on the user's report that it led to "No radius is known").
      - `besideSunOf` (`pick/starObject.ts`) runs `outcomeOf` on the picked star's object
        and gives the star the dialog draws, so the two can't disagree. Never offer it by
        which list a star came from, as it was: to the brightest stars alone, 16 of whose 165
        have no radius, and never to the stars within 20 ly, 77 of whose 116 do.
      - Until the object is in, the button holds its place, dimmed (`BesideSunPending`), so
        the ones beside it don't move under the pointer.
  - **The dialog opens out of the middle of the screen into its corners and closes back into
    it** (`opens-from-center` in `styles.css`, 2026-12-18, the user's design, after a Mac's
    window going to the Dock): 540 ms open, 400 ms closed. With reduced motion it fades.
    - **It waits at a point until its star is drawn** (`onDrawn` on `PortraitCanvas` and
      `SizeCanvas`), about 70 ms, at most 700 (`LATEST_MS`), while the map dims. Growing at the
      click, it dropped the frames WebGL's start took, and grew with the flat stand-in, the star
      fading in over it.
    - **Script plays the opening, at most 34 ms of it a frame** (`playOpening`). In a browser that
      has never drawn it, the GPU compiles what the growing window needs over a few frames of 50
      to 200 ms. Left to CSS's clock, the window skipped from a tenth to half its size. Played
      so, it waits out most of them as a speck.
    - Closed while it's still growing, it closes from the size it has got to (`--open-scale`).
      That's why `StageDialog` keeps the open state: Radix tells of a change only once the new
      styles are on.
    - Measured in headless Chrome on 2026-12-18 (1440 × 900, 165 Hz): a frame every 6 ms both
      ways once it has opened before.
  - **Every star is drawn alike**, as the field draws its stars (points of light, below). The
    map's own stars and the Sun are one more node of the field's records (`OWN_NODE` in
    `starlayer/renderer.ts`, `ownRecords` in `field/pick.ts`), drawn and picked with the
    field's.
    - A star whose only color is CNS5's G − RP from Hipparcos gets the BP − RP of a
      main-sequence star at that temperature (`bpRpForTemperature` in `stars.ts`).
    - A star with no G isn't drawn, as in the field.
    - The Sun, in no catalog with a G, is drawn by Casagrande & VandenBerg (2018)'s absolute G
      4.67 and BP − RP 0.82 (`sunStar` in `GaiaView.tsx`). Picking it clears the pick: it
      has no card.
    - Without WebGL2 (or once the context is lost) the 2D canvas draws the map's own stars
      as glows, and there's no field.
  - **Only the picked and hovered stars are ringed, and only they and a few landmarks are
    named.** Among millions of stars, more would clutter the view. So there are no planet-host
    rings, open circles, dashed rings, or names of nearby stars.
    - The picked star keeps its ring and name as the camera moves, so it can be found again.
      The hovered star's ring is fainter (0.55).
    - **Names** (`labels.ts`, `drawStarLabels` in `map.ts`) go to the picked, measured and hovered
      stars first, placed even where nothing is free, then to the landmarks, each where it
      overlaps no name placed before it.
      - A name already showing tries its own spot first, so names don't trade places as the view
        turns. Each fades in and out over 180 ms; `drawMap` returns whether one is still fading,
        and StarMap keeps drawing until done.
      - Names are outlined in the night's color rather than shadowed: readable over a crowd.
    - **The landmarks** (`landmarks.ts`, chosen by hand on 2026-12-05 and 2026-12-06) are
      named wherever there's room, a little fainter than a pick, so a reader can tell where
      the stars they know are. Add a name there to name one more.
      - Near the Sun: the Sun, Sirius, Vega, Arcturus and Aldebaran.
      - Orion: Betelgeuse, Rigel and Alnitak.
      - Farther out, each in a direction of its own: Antares (Scorpius, 170 pc), Canopus
        (95 pc), Polaris (133 pc), Deneb (Cygnus, 433 pc), the Garnet Star (μ Cep, about
        1,280 pc) and Rho Cassiopeiae (about 2,280 pc).
    - Most are among the map's own stars, matched by canonical name. The rest are looked for
      once the field is ready, as a search finds a field star (`fieldLandmark` in
      `GaiaView.tsx`, sharing `sourceInField` with `findInField`), and named as the list
      writes them. Their calls join the API calls.
      - The Garnet Star and Rho Cassiopeiae are looked for this way: both are too faint for
        the brightest stars, and Hipparcos's parallax can't place the Garnet Star.
      - Each costs `GET /objects/<name>`, its DR4 record and one node's ids per page load.
      - A landmark that can't be placed is logged, not shown.
    - Rings and names on points of light fade with the field's alpha (`fieldShown`, drawMap's
      `points`), not with `scales`' fade by distance from the Sun, which would hide them past
      about 250 pc while their stars still showed.
  - **Every star can be picked, the field's too** (`field/pick.ts`).
    - The GPU pick target is RGBA32UI: the kind of star, its node, and its place in the node.
    - The star nearest the cursor wins, measured in its own reach, so a bright star beats a
      faint one a pixel nearer.
    - A field star counts only where its light shows (`FIELD_VISIBLE` in `psf.ts`). Its record
      is read back from its node's buffer.
    - Its source id comes from `ids/<key>.bin` (the loader's `sourceId`, last 24 nodes
      kept), in the octree's release (`index.json`'s `catalog`, the loader's `release`). A
      hovered star asks for it only once the cursor rests 250 ms.
    - Picked, it's named by `GET /objects/Gaia DR4 <id>` (or DR3, for a DR3 octree) where the
      API knows the designation (`objectByDesignation`), else by its designation. A DR4
      designation reaches a stored object through its DR3 counterpart.
    - Its card's notes say how it was placed, and warn of what the record's flags say: a
      model distance, RUWE over 1.4, a distance uncertain by over 10%, and ESA's unreliable
      astrometry and G photometry.
  - **The field's requests are listed with the API calls** (`field/requests.ts`,
    `FieldRequests.tsx`). They're octree files, not API calls: the sheet's "Gaia field" tab
    gives totals and the latest 120.
  - **The Gaia field** (`gaia/field/`) draws an octree of static files around the map's own
    stars. Each node holds its cube's most luminous stars that no ancestor holds, so
    detail adds as the camera nears. `pnpm ingest gaia-slice` and `gaia-octree` build it
    (`ingest/README.md`).
    - **From Gaia DR4** (`--release dr4`, GAIA_DR4.md): every star DR4 can place within
      20 kpc, by its corrected parallax (parallax − `tentative_parallax_bias`) where that is
      at least 5 times its error and ESA doesn't flag the astrometry as unreliable, else by
      GSP-Phot's model distance, flagged as such.
    - The DR3 build before it held the 1 kpc sphere of stars with parallax over error ≥ 5.
      The app reads either.
  - **Where it's served** (`FIELD_BASE` in `field/loader.ts`):
    - in development, `pnpm dev` serves the directory GAIA_OCTREE_DIR names in
      `frontend/.env.local` at `/gaia-octree` (`vite.config.ts`);
    - in production, the public R2 bucket `arcosmos-octree` on its own hostname,
      `https://octree.arcosmos.space/gaia/dr4/v1`, through Cloudflare's cache (see Cost
      guardrails, under Operations). `pnpm ingest gaia-octree-upload` puts it there
      (`ingest/README.md`), each file immutable for a year, so a new build goes under a new
      version and `FIELD_BASE` follows it.
    - **Where the octree can't be reached,** the app draws no field and loads the nearby-stars
      catalogs' stars around wherever the camera settles (`useExploration.ts`, `explore.ts`):
      - The map reports a settle (`onSettle`) once the focus and distance have held for 400 ms.
        It loads a sphere around the focus about as wide as the camera's distance (4 to 25 pc,
        `exploreRadius`) from `GET /sky/nearby`, up to 8 pages of 1,000 (`starsAround` in
        `server/gaia.ts`).
      - Nothing loads within the map's own 20 ly, nor where a loaded sphere holds the new one's
        middle half (`covered`), nor past the table's reach, about 100 pc from the Sun
        (`reachable`), where a notice says so.
      - Past 50,000 explored stars the oldest go first. A sphere counts as loaded only once
        every page of it came, and while all its stars are kept (`intact`). Otherwise settling
        there loads it again.
    - Measured on 2026-12-05 in a fresh desktop browser: the opening view fetches 124 files
      (82 MB, 7.5 MB of it the index), and three minutes of the movie about 300 (110 MB).
  - **Which nodes** (`lod.ts`): brightest first as seen from the camera, until the star budget
    (below). Where the budget ends sets the cutoff magnitude. The next nodes past it are
    prefetched.
    - A node is taken whole by its brightest star at the nearest point of its cube, so the
      octree's root has the Sun a third of the way across (`gaia_octree.py`), never on a
      node's face. With the root centered on it, the full DR4 octree's starting view drew
      only stars brighter than G = 3.3; built off center, it reaches 8.7.
  - **The star budget** (`field/budget.ts`, built 2026-12-06): 2M on a desktop. A touch screen
    (`(pointer: coarse)`) starts at 600k and climbs a ladder to 2M (800k, 1M, 1.25M, 1.6M)
    while its frames keep pace, never below 600k (`BudgetGovernor`). Before then, 600k was a
    fixed guess, never measured on a phone.
    - **What more stars cost a phone:** GPU time every frame (a quad each, its vertex shader
      run four times), 20 bytes each on the GPU for 1.5 times the budget (60 MB at 2M), and
      their nodes' download. Frames show it first, so they're what the governor watches.
    - **Frames** (`FramePace`): a gap counts only when the next frame was asked for in time
      to come straight after the last (from within a frame, or from input before the next
      vsync). The screen's pace is the fastest window median kept (30 gaps), never past
      30 Hz's, since a page loading the index runs 90 ms frames. The target is that pace, at
      most 60 fps, so a phone in Low Power Mode climbs at 30. Gaps alone can't tell Low Power
      Mode from a GPU that only manages 30, so the target is the fastest pace seen, not the
      screen's promise.
    - **Steps:** up a rung once 90 frames drawing at least 85% of the budget keep within 1.2
      times the target at the 90th percentile; down a rung once 30 frames that a rung lower
      would draw fewer stars in have a median past 1.5 times it. Frames that upload nodes,
      and 1.5 s after a step, don't count. A rung stepped down from is closed for 30 s,
      doubling each time it fails again, up to 8 minutes.
    - The cutoff eases to a new budget, so nothing pops. The pool grows with the budget and
      never shrinks (`setBudget`), so stepping down evicts nothing still fading out.
    - Chrome's Data Saver (`navigator.connection.saveData`) holds a phone at 600k: more stars
      means more to download. Safari says nothing of iOS's Low Data Mode.
    - **For measuring a device:** `?budget=800k` (or `1.5m`, or a count) pins the budget on
      any device, and `?perf` shows frame times, the budget and why, the stars drawn and held,
      and the pixels drawn over the map (`PerfReadout.tsx`). The route keeps both
      (`validateSearch`) and GaiaView reads them once, so a search keeps them.
    - Checked in headless Chrome as a 390 × 844 phone (on the desktop's RTX 3070) on
      2026-12-06: it climbed from 600k to 2M in about 12 s and held.
    - On a real phone, a Samsung Galaxy S23 (a 2023 flagship) in production on 2026-12-06: it
      settled at 2M with a p90 of about 16.7 ms. Pinned at 4M it drew cleanly, but lagged
      while the camera moved: a still view is drawn once, and moving draws every star each
      frame. Mid-range and older phones, and the 600k floor on a low-end one, are still
      unmeasured.
  - **The loader's bounds** (`loader.ts`), pinned by a fast fly-through in `loader.test.ts`:
    - at most 6 fetches in flight, and a fetch no longer wanted is aborted;
    - the GPU holds at most 1.5 times the budget, least recently drawn evicted first (1.5
      times the most it has been, on a touch screen);
    - uploads take at most 6 MB a frame;
    - moving fast, the faintest magnitude drawn rises, up to 4 magnitudes;
    - a prefetched node is asked for only if it fits beside what's loaded and on its way, and
      is dropped if it arrives to a full pool. Kept waiting, it had the map draw every frame
      with the camera still;
    - a failed node is asked for again after 5 s, doubling to 2 minutes. Its timer asks for
      the frame, since with the camera still nothing else does.
  - **Each field star is a point of light** (`starlayer/psf.ts`), not a map star's disc.
    - Its light follows its apparent magnitude: 1 at `FIELD_FULL` (8, the exposure), more
      for a brighter star. Fainter, it falls at 0.65 of the true rate (`FIELD_FAINT_SLOPE`,
      `fieldLight`; 2026-12-06): 55% of that a magnitude fainter, not 40%. At the true rate a
      red dwarf a few parsecs off (G 11 or 12) was a speck of 1 to 2% grey until the camera
      closed right in; now it's a dim dot, still fainter than any brighter star.
    - The light is spread by a Moffat profile 1.6 canvas pixels wide at half its peak. So a
      faint star is a sharp point, and a bright one saturates to a white core with a glow in
      its color.
    - It's sized in canvas pixels, so a high-density screen draws it sharper.
    - Each star's quad reaches only as far as its light stays above a floor, so most cost a
      few pixels.
    - Drawn as the map's crowd look did (a 3 px disc with a sub-pixel body), the field
      looked blurred.
  - **Nothing pops:** a field star fades to nothing over the magnitude before the cutoff
    (`FIELD_CUT_SOFT`, 1.5 until 2026-12-06), which eases toward the budget's. The cutoff
    sits near G 9.7 to 9.9 around the Sun, so a red dwarf a few parsecs from the camera
    (G 11 to 12) is past it and not drawn: flown to, Wolf 359 shows only its ring. A new
    node also fades in over 400 ms. The field's light adds up in a
    half-float target, laid onto the canvas through 1 − e^−x, so faint stars make a haze
    and crowds never clip.
  - **The field and the model Galaxy trade places by zoom** (`fieldShown` in `map.ts`):
    the field is the stars up close, the model the Galaxy seen whole.
    - The field fades out as the camera's distance from its focus goes from 3 to 8 kpc
      (`FIELD_DIM_PC`, `FIELD_GONE_PC`), not as the camera leaves the Sun. So panning or
      flying across the field keeps it, the bulge included: faded by the distance from the
      Sun, the galactic center was a wall of the model's light with the field's stars gone.
    - It also gives way where the focus passes the octree's reach (the index's
      `max_distance_pc`, the loader's `reach`), gone by 1.25 times it, since past it the
      field holds no stars.
    - **The field's stars stand on black, as at the Sun.** The model's light gives way to
      the field (`uField` in `galaxy/shaders.ts`, squared, so it returns only once the
      field is mostly gone), and the Milky Way stays as quiet as the field shows
      (`galaxyView`'s `field`). Seen from inside, the model's disk was a bright haze over
      the field 300 pc from the Sun already, and even quiet, a flat gray veil inside the
      bulge: 26 of 255 between the stars, where the Sun's view is 0. Near the Sun only the
      real sky's band shows behind the field, as it fades out by 3 kpc.
    - A quiet sky has no speckle and no bright young stars of its own (`grain`, `bright`),
      which passed for more stars, and nothing in it gets much brighter than the band seen
      from the Sun (about 28 of 255).
    - Without a field (no octree served, or no WebGL2), the map's own stars fade as the camera
      leaves them (`scales`), and the sky brightens gradually to full at 6 kpc.
  - **The Milky Way behind the stars** (`galaxy/`) is drawn on a canvas of its own, from the
    map's camera (`galaxyView` in `map.ts`), so the two always agree.
    - Near the Sun it is the real sky: Gaia's EDR3 colour map (ESA/Gaia/DPAC, CC BY-SA 3.0 IGO,
      credited on the frame and below it), in galactic coordinates like the map.
      `uv run frontend/scripts/build-sky-map.py <source png>` builds `public/sky/gaia-edr3/`
      (3.3 MB) from ESA's 16000 × 8000 equirectangular PNG: luma in eight tiles at 8192 × 4096,
      chroma at a quarter, so it takes about 40 MB of GPU memory.
    - Behind the stars the sky is quiet (`quiet` in `galaxyView`): read from coarse mip levels,
      black below a high floor, and faint, so only the band's broad glow shows, brightest toward
      the galactic center, and nothing in it passes for a star.
    - Farther out it is a model (`galaxy/model.ts`), marched through in the shader. The Sun is
      8.15 kpc from the center, the R0 that Reid et al. (2019) assume for their arm fits, and
      20.8 pc above the plane. The arms are their fits over their data; past it, each of the
      four runs on nearly as bright at one pitch (`WIND`, 12.5°), in to the bar and out to the
      disk's edge, so the far side, which nobody has mapped, winds out as the near side does.
      The bar and disk follow Bland-Hawthorn & Gerhard (2016). Most of the light is the old
      disk, speckled like unresolved stars; the arms are brighter bands in it (about 2:1),
      fading outward. `model.test.ts` pins the Sun between the Sagittarius–Carina and Perseus
      arms, at the Local Arm's inner edge, and four arms or more at every azimuth.
    - **Its colors are exaggerated, as artists' renderings are** (`shaders.ts`), so it isn't
      only white: the old disk golden toward the center and blue-gray outward, the arms blue
      with sparse bright stars, HII nebulae a few hundred parsecs across in red-pink, and dust
      that reddens what it dims, so its lanes read brown. Up close, the HII regions break into
      clumps within those nebulae.
    - It renders a still frame at up to 3.7 million pixels (a full 1440p screen). While the
      model moves it draws at most 2.5 million, and fewer on a GPU that can't hold about 40
      fps. It draws one frame at full resolution once the view stops.
    - Each ray takes 24 to 96 samples, depending on how much of the disk it crosses.
    - **In its shaders, sample textures with explicit levels or gradients** (`textureLod`,
      `textureGrad`), and take `dFdx`/`dFdy` outside branches and loops. On Windows, Chrome
      and Edge compile WebGL to Direct3D through ANGLE, which flattens a branch holding an
      implicit-derivative sample. The whole galaxy march then ran at every pixel even where
      `uModel` was 0, costing 25 ms per frame at 1440p instead of 0.1.
    - Without WebGL2 (or on a software renderer) the map stays on black.
  - **Keep the field off the page's render path.** Its counts and requests reach the page
    through stores (`field/status.ts`, `field/requests.ts`) that only the lines showing them
    read. When the counts were the app's state, each update (up to twice a second while
    loading) re-rendered the whole page, about 45 ms in development, and dropped frames
    during flight. Each node has its own vertex array, so drawing it binds one object.
  - **No duplicates:** the field hides the map's own stars by Gaia DR3 id (`FieldHidden`), and
    the brightest stars along their sightlines (above).
    Only the nodes touching one of its spheres fetch their DR3 ids to find them: the 20 ly
    around the Sun, and 1 pc around each star searched beyond it. A DR4 octree gives each
    star's DR3 counterpart (`dr3_source_id`) in `dr3/<key>.bin`, 0 where it has none; a DR3
    one, `ids/<key>.bin`. Drawn twice, a star would be twice as bright. While the field is
    ready nothing is explored.
  - **The movie tours the Gaia field, kiloparsecs around the Sun** (`movie.ts`, 2026-12-06), with
    the interface hidden, and the cursor too once still. M or the dock's Tour button starts it.
    Any key but F, a press or a scroll stops it where it is, the interface as it was before.
    - **Where it goes** is read from the octree's index alone (`field/places.ts`, the loader's
      `populated()`). Its 256 pc cubes are binned by direction (12 of galactic longitude) and
      distance from the Sun (shells out to 4.5 kpc). Each bin gives its most populated cube
      within 400 pc of the plane, placed where its stars' light is (the index's
      `sub_centroid`, else the cube's middle). On the DR4 octree: 49 places from 200 pc to
      3.2 kpc.
    - The Sun and the landmarks (`landmarks.ts`) join them. The movie asks for its places
      again at each shot, since the field's and the far landmarks arrive as the field loads.
    - **Shots:**
      - a visit, closer the nearer the Sun: a star from 12 pc (Rho Cassiopeiae from 110 to
        340), a region from 150 pc;
      - an orbit after each visit and vista;
      - a glide through the stars, at most 700 pc from its focus and 1.2 kpc long;
      - a vista, 0.9 to 1.8 kpc back over a rich region, low over the disk.
    - **It spreads.** A visit prefers a hop of 200 pc to 2.5 kpc (never past 3.5) to a place
      far from the last 8 it saw. Places are weighted by the stars around them (the square
      root of their count against the median, 0.3 to 1.6), landmarks 1.5 times. In ten
      minutes it reaches 2 to 3.5 kpc from the Sun, in 6 to 8 of 8 directions.
    - **It stays where the field looks good.** The camera keeps within 1.8 kpc of its focus
      (`HIGHEST`), pitched −0.25 to 0.6, and the focus within 400 pc of the Sun's height.
      From high above, the disk is too far to show its stars, and past 3 kpc the field gives
      way to the model Galaxy. Flights pull back less than a double-click's to stay under it
      (`FLIGHT_RHOS`). A glide headed out of the places turns toward one nearer the Sun.
    - **It never moves fast enough to thin the field:** the eye stays under 0.6 of its
      distance a second (the loader's `SPEED_EASY`), at most about 0.5 in the tests, and a
      flight takes 8 to 36 s.
    - Started outside the field (the whole Milky Way, or beyond the places), it dives in to the
      Sun first.
    - `movie.test.ts` pins its smoothness, bounds, spread and shot order over ten minutes, on
      places like the DR4 octree's; `field/places.test.ts` pins the places. Played in
      headless Chrome on 2026-12-06: about 2M stars drawn through every shot, none dropped for
      speed.
  - **Not built yet:** glows for unloaded nodes, prefetching a flight's destination,
    decoding in a worker, and an index read in parts: the DR4 octree's is 7.3 MB, read
    whole before anything is drawn.
- **Size comparison** (`/apps/sizes`, and each pair's page, `/compare/sun-vs-betelgeuse`:
  see Search engines) draws two stars or planets side by side at their true relative size,
  the first on the left. It opens on the Sun and Betelgeuse: `/apps/sizes` without a query
  moves (301) to that pair's page, the app's only page (see Search engines).
  - It calls `GET /objects/{q}` for each, then its `/classifications` by id
    (`server/sizes.ts`). The star is drawn with the portrait's look (`portraitWithEstimate`,
    its first star), at the radius the lookup shows (`sizes/radius.ts`):
    - a radius derived from a measured diameter, else a published one in R☉, else one
      derived from JSDC's estimated diameter or inferred from a luminosity and a
      temperature, else Gaia DR4's model radius, but never for a white dwarf (Object lookup,
      above). The tooltip and card say which. A model
      radius's error, for rounding the ratio, is the wider side of its percentiles;
    - for the Sun, 1 R☉, the IAU's nominal radius.
  - It draws what the lookup draws a portrait of: an untyped object isn't a star here
    either. Aldebaran (`LP?`) is typed a star by its confirmed SIMBAD types (see Types).
    The 14 JSDC stars still untyped are SIMBAD blends (`mul`).
  - **A planet** (typed `planet`) is drawn at the radius a paper published, as the NASA
    Exoplanet Archive lists it (`planetRadius`), in R⊕ and printed so. The comparison
    converts it to R☉ (`value`), the one scale both sides share, at the IAU's equatorial
    6,378.1 km, which the archive uses (its R♃ is 11.209 R⊕).
    - A radius the archive calculated from the mass (reference "Calculated Value",
      `isCalculated` in `format.ts`) isn't drawn: it estimates what a planet of that mass
      might be, often from a minimum mass. `missingPlanetRadiusReason` says so (Proxima b,
      51 Peg b). Of the archive's 6,464 planets, 1,540 have only such a radius and 55 a
      limit or none (2026-12-02).
    - **Its look is a stand-in** (`sizes/planet.ts`): rock below 1.6 R⊕, a Neptune-like
      world under haze up to 6 R⊕, a banded gas giant above, in made-up colors. The zoom
      bar's hint and the planet's card say so. It's lit from its star's side, or from the
      upper left beside another planet (`lightFor` in `renderer.ts`).
    - The shader's planet path (`world` in `shaders.ts`, chosen by `uWorld`) reads its
      noise with `textureLod`, so ANGLE doesn't flatten the branch and a star's pixels
      don't pay for it.
    - **The Sun's planets** are drawn at their equatorial radius across, in km as the IAU
      gives it, and their polar radius from pole to pole (`flatteningOf` in `planet.ts`):
      Saturn's outline is about a tenth shorter than wide. North tips toward the viewer, and
      they turn as the planets do.
    - **Mercury, Earth, Mars and Jupiter wear NASA's global maps** (`NASA_MAPS`,
      `public/planets/`), built by `uv run frontend/scripts/build-planet-maps.py <dir>`, which
      records each source and checksum in `CREDITS.txt`:
      - Mercury: MESSENGER's PIA15063 (monochrome);
      - Earth: SVS's Blue Marble (no clouds at this size);
      - Mars: NASA 3D Resources' Viking map (1440 × 720, the largest);
      - Jupiter: Cassini's PIA07782.

      The card names each map and its credit. The renderer loads a map into a mipmapped
      texture and the shader reads it with `textureLod`; until it loads, or if it fails, the
      planet keeps its stand-in in its own colors (`SOLAR_LOOKS`).
    - **The other four have no map to wear.** Venus (clouds) and Uranus (haze) are nearly
      featureless in visible light and drawn so. NASA has no visible global map of Saturn or
      Neptune (its 3D textures of them are marked fictional), so their bands and clouds are
      stand-ins in their own colors. The card says which.
    - **Each atmosphere's glow takes its own color** (`air`): Earth's is blue, bare rock has
      none.
  - A query that gives nothing with a radius (not found, a galaxy, VY CMa) heads a
    `PanelPage` saying why. For a star with no radius, `missingRadiusReason` says which
    piece is missing: any angular diameter, or a parallax good to 5 sigma (μ Cep has a
    JSDC diameter, but Gaia's parallax is 0.12 ± 0.26 mas).
  - **Zoom** runs from both stars in view to the smaller one at half the frame's shorter
    side (`sizes/layout.ts`, a log scale).
    - The smaller star moves to the middle as the view closes in. The larger stays a fixed
      gap away, as a wall of its surface.
    - Zoom with the card's slider (`ZoomBar`, with the magnification), the dock's buttons
      (`ZoomButtons`: −, +, Show both), scrolling, pinch, and + − 0 with the drawing focused.
      The drawing's labels keep each name and radius, so it reads with the card hidden.
  - **Drawing.** `startComparison` in `portrait/renderer.ts` runs the portrait's star shader
    with both stars at their layout positions.
    - A star larger than half the frame keeps the rim, glow and flames it would have at that
      size (`lim` in `shaders.ts`), so no portrait changes.
    - Surface detail stops at the same depth however large the star is drawn, so a star
      far larger than the frame shows its surface magnified, not finer.
    - A star under 6 px is ringed. A label whose star's center is off screen points to it
      from the top of the view.
  - Radii the API derives are rounded to their uncertainty, published ones printed as
    published. The ratio is rounded to the two radii's combined uncertainty.
  - Below the frame: the pair's article (see Search engines), then each card showing where
    its radius comes from (`RadiusBlock`), then links to other comparisons.
- **H–R diagram** (`/apps/hr?q=…&d=…&poe=…&eye=true&regions=false&radii=true&bright=false&sel=…`,
  `components/apps/hr/`) plots every star of the nearby-stars table by BP − RP and absolute
  G. It is the first app built for teaching: OpenStax *Astronomy 2e* sections 18.4 (the
  diagram), 18.1 (the census) and 19.2 (parallax).
  - **Data.** It loads `GET /stars/all` once (`useStars.ts`), through its own relay at
    `/apps/hr/stars.arrow` and the app label `hr`, and reads it with
    `readAllStars` (`nearby/allStars.ts`). `placeStars` (`plot.ts`) keeps the 324,464 rows with
    an absolute G and a color as typed arrays. The 7,540 others aren't plotted, and a notice
    says so.
    - The relay (`routes/apps/hr/stars[.]arrow.ts`) is gzipped by the runtime to about 12 MB,
      since Cloudflare doesn't compress Arrow's media type. `wrangler dev` and the Vite plugin
      send it uncompressed, renaming the header `mf-content-encoding`.
    - Arrow's reader is a lazy chunk of its own, 39 KB gzipped.
    - **The diagram says while it loads** (`viewport/StageStatus.tsx`): a spinner and
      the megabytes received, centered in the free area, or why the stars didn't load. The
      stream takes a second to a few, and the plot was empty meanwhile. The server's page
      has it, so it shows from the first paint.
    - The 137 bright stars with CNS5's Hipparcos values are placed at the BP − RP of a
      main-sequence star at the temperature their G − RP gives (`bpRpForTemperature` in
      `scales.ts`), flagged `converted`, and their cards say so.
    - The Sun is always marked, by Casagrande & VandenBerg (2018): absolute G 4.67,
      BP − RP 0.82 (`SUN` in `scales.ts`).
  - **The whole state is in the URL** (`search.ts`), so a worksheet can link to an exact
    diagram. Only `q` reaches the server. A control answers at once and the URL follows
    250 ms after the last change (`change` in `HrView.tsx`).
    - `d` is the farthest distance in parsecs, `poe` the least parallax over error, `eye`
      only stars brighter than apparent G 6.
    - `regions=false` hides the regions' names, `radii` draws the radius lines,
      `bright=false` hides the brightest stars, and `sel` is the selected box as
      `x0,x1,y0,y1`.
  - **A searched star is picked, not navigated to.** The loader asks
    `GET /objects/{q}/nearby` for the smallest sphere (`viewDiagram` in `server/hr.ts`), and
    its center's catalog and record name the row. A planet stands for its host. For a star
    beyond the table it asks `GET /objects/{q}` which object that is, and picks it if it is
    one of the brightest stars (below). Otherwise, or with no G or color, it is a notice.
  - **A Gaia id the API can't resolve is still found.** Most Gaia sources have no object,
    but a nearby one is a row of the table, which GCNS keys by Gaia source id, so the
    diagram picks it from there (`gaiaIdOf` in `search.ts`, `findLocated`). Only this app
    does: the others need the API to know the object.
  - **The brightest stars** (`bright.ts`, on unless `bright=false`) fill in the supergiants.
    The loader asks `GET /stars/bright?hp_mag_max=3 mag` (165 stars) with every page load.
    - One the nearby-stars table holds (`nearby_star`, and plotted) keeps its own point and
      only gets its name. The others are **marked** (✦) from `gaia_estimate`, with bars one
      sigma long each way: about 100, among them every supergiant.
    - A marked star needs an estimated BP − RP and absolute G and the API's
      `distance_from_sun`, the distance its page gives. The rest are counted as unplaced.
      The parallax filter reads its distance over its error.
    - They're chosen for being bright, not near, so the census never counts them, the
      selection box ignores them, and the panel's notice says so. The distance and parallax
      filters apply to them.
    - Names (`drawBrightest` in `draw.ts`) go to proper names only, brightest in the sky
      first, each on the first of right, left, above, below and the corners that's clear of
      other names and of the marks (`placeName`). A star with its own point reserves no room.
    - **Names are capped by spacing**, since naming every one crowded the blue giants: a star
      is named only if no named star is within 64 px (`NAME_SPACING`), so closing in names
      more. The first-magnitude stars (Hp under 1.5, `prominent`: Rigel, Deneb, Antares,
      Aldebaran) need only 24 px, and are named over a mark if nothing is clear. The
      first-magnitude supergiants are always named: Rigel and Deneb lie 20 px apart.
    - A mark is picked before any plotted star (`MARK_REACH`), as `{ kind: "bright", hip }`.
      Its card (`BrightDetails`) prints the Hipparcos values as published and the estimates.
    - `HOME` reaches absolute G −9 for them. "Supergiants" joins the regions' names, over
      the top of the band, while a marked star is more luminous than absolute G −4.5.
  - **A picked star's values** come from `GET /sky/nearby` for a 0.001 pc sphere at its
    place (`useRecord`), picked out by its key, and are printed as published.
    A hovered star shows only its name, since the stream's values are float32.
  - **The stars are drawn on the GPU** (`gpuStars.ts`, WebGL2, 2026-12-19), at the screen's own
    resolution while the view moves too, up to 8.3 million pixels. Each adds its color to the
    pixels around it, and the sums are mapped by 1 − e^−m, keeping the color and whitening by
    the logarithm of the density. The axes, guides, rings and names are a 2D canvas over it
    (`draw.ts`).
    - **Before, the processor drew them,** about 10 ms per million pixels, so at half the
      resolution each way while the view moved, which the user found soft.
    - **It's built as the Milky Way map's star layer is:** a quad per star, their light added up
      in a half-float target, then one pass onto the canvas. The two share `lib/webgl.ts` (a
      program, the float target, the full-view triangle) and nothing of their looks.
    - **Where there's no GPU to draw with, `splat.ts` still does** (`cpuStars` in
      `painter.ts`), as before: no WebGL2, only a software renderer, no float target, or a lost
      context. The selection's sphere (`SkyInset`) is always drawn by it.
    - **The two draw one picture,** from the same sizes and constants (`splat.ts`). So a change
      to the look is made in both: the shaders are `accumulate` and `toneMap`. Compared in
      headless Chrome at eight views and two densities, they differ by at most 3 of 255, but
      for a few stars a pixel over, and at the frame's edge, where a star just outside now
      shows its near side.
    - Every star takes about 0.7 ms of GPU time a frame on an RTX 3070, from 1088 × 675 to
      3328 × 1835, and under 1 ms of script, against the processor's 4.5 to 13 ms at a quarter of the
      pixels. Integrated GPUs are unmeasured.
    - A star under 1.3 drawn pixels in radius is a soft Gaussian point, placed on a whole pixel,
      which reads well in a crowd. Closed in, it's a disc placed to a fraction of a pixel, its
      edge sharpening to one pixel by twice that size (`pointOf`). A Gaussian that large looked
      blurred.
  - **The top and right axes are readings, not data** (`scales.ts`): the spectral class and
    temperature of a main-sequence star of each color (`nearby/stars.ts`'s color
    table, inverted), and luminosity in the G band with the Sun as 1.
  - **Lines of constant radius** treat a star as a blackbody at 622 nm at that temperature,
    scaled from the Sun. They're good to a few tenths of a magnitude, and the page says so.
  - **The panel's counts** (`census` in `plot.ts`) are the page's own: stars plotted, the
    share fainter than the Sun, and rough counts of white dwarfs (bluer than BP − RP 2 and
    below M_G = 10 + 2.6 (BP − RP)) and giants (redder than 0.9 and above
    M_G = 1.6 + 2.2 (BP − RP)). Each says how it was counted.
  - **Selecting a box** (Shift + drag, B, or the button) dims the rest and shows where the
    selected stars are in space (`SkyInset.tsx`): a sphere around the Sun that turns.
    - Its card downloads the selected stars as CSV (`export.ts`): catalog, record, name,
      designation, color, absolute G, distance, parallax over error and planet count, as the
      stream holds them. A float32 is written with the fewest digits that give it back.
  - **A picked star's card links to its page,** and to the stars nearest it there, to the size
    comparison beside the Sun when it has a radius, and to the system viewer when it has
    planets. For the radius, each pick asks for the star's object and classifications
    (`starObject` in `server/hr.ts`), which join the API calls.
  - **It runs a lab's activity when a page hands it one** (`HrView`'s `lab` prop, `HrLab`),
    in the labs' frame (`LabActivity`), not a Viewport. Its own page, `/apps/hr`, hands it none,
    and only points to the lab. See Classroom, below.
    - `hr/lab.ts` is what the diagram offers a lab: its `Situation` (the census, the
      selection, the pick, and a count within a distance) and the two tasks only it can
      check, `selectRegion` and `pickRegion`. It names no activity.
    - A box is right when it holds 70% of its group (`SELECT_HELD`) and 60% of what it holds
      is the group (`SELECT_PURE`): a rectangle around a slanted band can't do much better.
    - The step's card holds the step, then only the search's own notices, a search
      (`LabFind`), the diagram's buttons and what's picked or boxed. It shows the counts only
      for a step that reads one (`facts`), since they would answer most questions, and the
      filters only for a step that sets `controls`.
    - A step that asks for a box offers "Draw a box" (`LabTool`), so it works by touch too.
    - A new step clears the pick and any half-made selection, except the star the step
      itself searches for, and drops a filter change still waiting to reach the URL.
    - **The plain diagram stays free and public for now**, like the other apps. This may be
      revisited.
  - **Controls:** drag pans, scrolling, pinch, double click and
    + and − zoom, 0 resets, a click picks, Escape clears the selecting, then the selection,
    then the pick.
  - **Not built yet:** cluster diagrams from the Gaia tiles, placing a star by hand from its
    parallax and magnitude, and textbook axes (luminosity against temperature). The
    supergiants' places aren't corrected for dust.

- **Constellations** (`/apps/constellations`, and each constellation's page,
  `/constellations/orion?star=…`: see Search engines; `components/apps/constellations/`)
  is a carousel of twenty well-known constellations: the one shown in the middle of the
  frame, its two neighbors at the sides, smaller and out of focus, each with its name
  under it, over the sky of the one shown. Each star of the one
  shown is named and is a button; picking one shows what the API knows about it.
  It is for fun more than for research.
  - **The figures are written by hand**, in `frontend/scripts/build-constellations.mjs`:
    which stars each is drawn from and which are joined. A figure is a convention (the IAU
    defines only boundaries), so no catalog holds one. Stars are named as SIMBAD writes
    Bayer and Flamsteed designations (`alf Ori`, `mu. UMa`, `del02 Lyr`, `23 UMa`).
    - `mu UMa` without the dot is the variable star MU UMa, so keep SIMBAD's spelling.
    - A system SIMBAD gives no magnitude for is named by its bright component
      (`zet01 UMa`, `gam01 Leo`, `alf01 Cru`).
  - **`node frontend/scripts/build-constellations.mjs` writes `figures.ts`.** It asks
    SIMBAD's TAP service (CDS, then the mirrors) for each star's V and B, and fails if a star
    isn't found. The API holds no visual magnitude for most bright stars: SIMBAD's fluxes
    aren't harvested and Gaia has no G for them. So V (Gaia's G for two stars without one)
    and B − V come with the figure, and only size and tint the stars. The page says so.
    Hosting a bright-star catalog would let the API give them.
  - **Everything else is the API's.** The loader sends one `POST /objects/resolve` with
    the figure's designations (`viewConstellation` in `server/constellations.ts`), and draws
    from the positions it returns. A picked star's record is `GET /objects/{id}`
    (`constellationStar`), asked for once per visit, and joins the API calls.
  - **The carousel** (`Carousel.tsx`) is drawn across the whole frame, not in a `Stage`.
    - `carouselLayout` (`chart.ts`) puts the focused figure's box in the frame's middle,
      as wide as the card's column allows, with the same margin kept on the right.
      Where that leaves under 340 px (a tablet), the box takes the free area instead. On a
      phone the neighbors are slivers at the edges.
    - Every figure is laid out in the focus box, then moved to its place with a CSS
      transform, blur and opacity, which transition over 700 ms. So paging slides the old
      figure down the carousel, shrinking, as the new one comes into focus. Figures two
      places away are kept too, unseen, so one slides in from beyond the edge.
    - The figures are rendered in `FIGURES`' order and keyed by constellation, so each
      keeps its element as it moves. The carousel is its own stacking context (`isolate`),
      or a neighbor's name would show over the card.
    - A neighbor is a link to itself (its whole place, with an arrow at the frame's edge
      and its name below). The picker in the search box's place (`Picker`: back, a menu of all
      twenty, forward), the left and right keys, and a swipe page too.
    - **Each figure's name sits under it** and moves with it, in a layer of its own that
      isn't blurred: 28 px with what the name means for the one shown, scaled back up to
      15 px at the sides (left out on a phone). `fit` keeps a deeper margin under the
      figure for it (`MARGIN.bottom`), so the figure sits above the box's middle.
  - **The sky behind** (`sky.ts`, `SkyBackdrop.tsx`) is a canvas across the frame.
    - **The glow is the real Milky Way.** It reads the Milky Way map's Gaia EDR3 sky
      (`public/sky/gaia-edr3/`, luma only), reprojected to the chart of the one shown:
      each 4 px cell of the frame goes back through the chart's fit and projection
      (`unproject`) to ICRS, to galactic coordinates, to a map pixel. So Cygnus lies along
      the band with the Great Rift down its body. The Carousel computes the same center
      and fit as the chart does (`SkyView`), or the two would drift apart.
    - Only the tiles a view touches are fetched (one to four of eight, about 400 KB each),
      shrunk to 512 px a side and kept as one channel, 2 MB for the whole sky.
    - `glowOf` drops the dark sky away from the band to nothing and caps the glow at
      0.26, so it never competes with the figure. Tune the backdrop's strength there.
    - **The points of light are decoration, not stars.** The map has no single stars (they
      were median-filtered out) and the API has no bright-star catalog to draw the faint
      ones from. They're scattered by a generator seeded with the constellation, denser
      where the glow is, far smaller and fainter than a figure's stars, and the panel's
      hint says what they are. Replace them with real stars once a catalog is hosted.
    - Two canvases crossfade over 1.1 s as the constellation changes. The frame credits
      the map (ESA/Gaia/DPAC, CC BY-SA 3.0 IGO), as does the hint.
  - **Each constellation's stars are asked for once per page load** (`data.ts`). The
    route's loader and the carousel's neighbors both go through `loadConstellation`, which
    keeps each answer in the browser (never on the server), so paging to a neighbor already
    drawn asks for nothing.
    - The constellation (the route's `key`) is the loader's only dependency, so picking a
      star (`star`, set with `replace` on the page it's on) asks for nothing either.
    - `pending` is the router's `isLoading`, not its status, so a pick doesn't dim the chart.
  - **The chart** (`chart.ts`, `ConstellationChart.tsx`) is an SVG: a stereographic
    projection about the middle of the figure's stars, north up and east left, fitted to
    its box and capped at 64 px per degree, with a scale bar.
    - Names are a star's canonical name when it's a proper name, else its designation with
      the Greek letter (`names.ts`). `placeLabels` puts each beside its star, brightest
      first, clear of other names, stars, lines and the edges.
    - A neighbor is the same chart unfocused: no names, scale bar or buttons, and its
      stars and lines drawn larger, since it is shown at about a third of the size.
    - When first drawn, a figure's lines draw themselves and its stars come up, brightest
      first (CSS in the carousel, off for reduced motion).
  - **The picked star** leads the card (`StarCard.tsx`): name, type and
    position at once from the resolve call, then the lookup's `keyFacts` as its record
    arrives, with links to the lookup and, when it has a radius, the size comparison.
  - Below the frame, the figure's stars as a table, the chart's readable alternative.
  - **Not built yet:** turning a figure in 3D by its stars' parallaxes, real faint stars
    behind it, and other sky cultures' figures.

**Classroom** (the labs' own host, `labs.arcosmos.space`, below; the site's header links it as Labs
only under `vp dev`, for building labs, and the footer not at all; the H–R diagram and the sitemap
still link it) is the section for teaching: labs built on the apps' instruments. The
apps under `/apps` stay free and public; the labs are what is to be sold. So far there are four
labs, on the H–R diagram, the habitable zone, Kepler's third law and what planets are made of, and
three drafts that only development offers: the scale of the universe, measuring a star's size, and
nearest and brightest. Professors assign them from a dashboard (`/classroom`,
below). Nothing is charged for; the keys and the dashboard are for approved instructors.

- **The labs have a host of their own, `labs.arcosmos.space`** (the user's decision, 2026-12-22:
  the labs are sold to instructors, and aren't to be confused with the API or share its pages).
  One Worker and one route tree serve both hosts (`lib/hosts.ts`).
  - **Addresses.** The labs' routes keep their paths (`/labs/…`, `/classroom/…`, `/a/…`), and the
    router rewrites addresses as it reads and writes them (`rewrite` in `router.tsx`,
    `HOST_REWRITE`): on the labs' host `/hr/census` is the route `/labs/hr/census`, `/` is
    `/labs`, and `/classroom` and `/a/<code>` are themselves. A link is written on the host its
    route belongs to, so one across hosts is a full address and loads the page anew. A host is
    the labs' by its first label alone (`labs.`), so the rules are the same locally.
  - **Moves.** The Worker's entry (`src/server.ts`, `movedTo`) answers a labs' route asked for
    on the site with a 301 to the labs' host, and a route's own path on the labs' host
    (`/labs/hr`, as an old link or a sign-in's return has it) with a 301 to its short address.
    Server functions (`/_…`) are never moved.
  - **Both hosts serve** signing in (`/sign-in`, `/auth/*`) and the instruments' Arrow streams
    (any `*.arrow`, such as `/apps/hr/stars.arrow`), which a page fetches from its own host.
    Any other path on the labs' host reads as a lab's, so an unknown one goes to the labs'
    home. A lab can't take an id that names something else there (`RESERVED_ON_LABS`, held by
    `labs.test.ts`).
  - **Its own look.** On the labs' host the root draws `LabsHeader` and `LabsFooter`
    (`components/layout/LabsChrome.tsx`) instead of the site's. It knows the host from the
    router's origin (`useOnLabsHost`), so the server's render and the browser's agree.
    - The header has the wordmark with "Labs", leading to the labs' home (`HomeLink`), and the
      account menu, which holds only "Your classes" and "Sign out" there.
    - The footer leads back to Arcosmos, in the site's words, with the privacy policy,
      the terms of service and contact.
    - Titles end "| Arcosmos Labs", and a 404 there points to the labs.
  - **Its own sign-in** (`api/src/auth.ts`). The API answers `/auth/*` for the labs' origin
    with that origin as Better Auth's base URL, so the cookie and the callbacks are that host's.
    That instance is no authorization server for apps.
    - It reaches the same people: a sign-in on either host is the one `auth_user`. Signed in
      on one host, a person is still signed out on the other.
    - The sign-in page there returns to `/classroom` by default, and speaks to instructors.
  - **Canonical addresses** of labs' pages are on the labs' host (`siteUrl`, `LABS_ORIGIN`),
    as are the sitemap's entries for them. So are the links the labs make, whatever page makes
    them: a student's (`studentLink`) and a report's steps (`stepUrl`).
  - **Locally** the labs are at `http://labs.localhost:3000`, beside `localhost:3000`: Chrome and
    Firefox send `*.localhost` to the machine, and Vite accepts it. `pnpm dev`'s API signs
    people in on both. Whether Google's sign-in takes `http://labs.localhost:3000` as a callback
    is untried.
  - **Production needs**, once:
    - the frontend's deploy, which creates `labs.arcosmos.space` (a Custom Domain in
      `frontend/wrangler.jsonc`), after the API's, whose labs' sign-in is otherwise a 404;
    - Google's OAuth client: `https://labs.arcosmos.space/auth/callback/google` among its
      redirect URIs;
    - GitHub: an OAuth app takes one callback, so a second app for
      `https://labs.arcosmos.space/auth/callback/github`, with its `LABS_GITHUB_CLIENT_ID` and
      `LABS_GITHUB_CLIENT_SECRET` put as the API's secrets. Without them the labs use the site's
      app, which works only for a GitHub App listing both callbacks;
    - the octree bucket's CORS (`ingest/octree-cors.json`, which names the labs' host now, for
      the scale lab's Milky Way): from `api/`,
      `npx wrangler r2 bucket cors set arcosmos-octree --file ../ingest/octree-cors.json`.
  - **Checked** in headless Chrome against the dev servers on 2026-12-22, as a throwaway
    instructor signed in on the labs' host only:
    - the site's `/labs`, `/classroom` and a student's link moved there;
    - the labs' home, a lab's page, the H–R lab's activity (its stars from the labs' host) and
      the dashboard rendered there;
    - the site showed the same person signed out;
    - the account menu held "Your classes" and "Sign out".
- **Three layers, kept apart:**
  - **The engine** (`components/labs/`) knows no instrument. `engine.ts` has the types
    (`Activity<S, D>`, `Step`, `Question`), `check`, and `stepAt`; `LabStep.tsx` shows a step
    in a lab's card (`LabStepBody`), and the report; `LabActivity.tsx` runs a step in the
    labs' frame (below), or `LabHeadline.tsx` as a headline over the drawing; `stepForm.tsx`
    is the form both answer by; `report.ts` makes the printed report and key;
    `useAnswers.ts` keeps a student's answers (stored by `saved.ts`) and sends them where the
    activity runs for a class (`assignment.tsx`); `LabPages.tsx` has the section's page pieces.
  - **An instrument's lab interface** (`components/apps/hr/lab.ts`,
    `components/apps/hz/lab.ts`, `components/apps/scale/lab.ts`,
    `components/apps/star-size/lab.ts`) says what its situation `S` and state `D` are, and
    adds its own tasks.
  - **Lab content** (`frontend/private/labs/<id>/`, in the private repo; see Repo layout).
    Each lab's folder holds:
    - `lab.ts`, exporting `LAB`: the lab, its activities, and its page's and reports' words;
    - `activities.ts`, the activities;
    - `keys.ts`, the keys (`keyTo`);
    - `card.webp`, its card's picture on `/labs` (its `image`), drawn from the running site by
      the private repo's `scripts/build-lab-cards.mjs`.
- **The labs are what gets sold and the core is open source**, so the site's public code never
  imports lab content:
  - **The registry** (`src/lib/labs.ts`) finds each lab by glob (`private/labs/*/lab.ts`), so a
    clone without the private repo builds with no labs. Its `Lab` type is what a `lab.ts`
    gives: a union by `instrument` (`hr`, `habitable-zone`, `scale`, `star-size`, `kepler`,
    `magnitudes` or `planets`), each
    with its own activities' type (`LabInstrument`). The pages and links take any lab's activity
    (`LabActivity`).
  - **A `draft: true` lab is offered only in development** (2026-12-19). Elsewhere its pages
    go to `/labs`, its key isn't given, and it stays under Coming soon, where its id
    (`upcoming.ts`) keeps its card. Opened, it leaves that list by itself. Its questions are
    still in the browser's bundle, as every lab's are.
  - It also makes a lab's links (`labPage`, `stepLink`, `stepUrl`) and a report's
    `reportSource`.
  - A lab's id is its folder's name, which `lib/labs.test.ts` holds.
  - `lib/lab-ids.ts` lists the labs without loading them, for the plain diagram's pointer.
  - Content may import the engine, an instrument's lab interface and the registry's types.
    `lab.ts` goes to the browser, so it must never import `keys.ts`.
- **Pages** (`routes/labs/`, and `routes/_lab/labs/` for an activity):
  - `/labs` lists the labs and says how one works, or that this copy has none. Each lab is a
    `LabCard` (`components/labs/LabCard.tsx`, 2026-12-13): its title above a picture of its
    instrument, the whole a link. Hovered or focused, a drawer slides up over the picture's
    foot with the summary, the activities' length and the textbook; where there's no hover (a
    phone), it sits under the picture. The page is meant to be where instructors are sent to
    browse, so it should look its best.
  - Under them, **Coming soon**: labs still being built, from the private repo's
    `upcoming/upcoming.ts` (`UPCOMING` in `lib/labs.ts`, found by glob like the labs). Each
    is a `LabCard` with no link: not clickable, its picture dimmed until hovered, and no
    "Open the lab". So far the scale of the universe and our place in the Milky Way. A lab that opens moves from that
    list to a folder of its own.
  - `/labs/pilot` (`pilot.tsx`, on the labs' host `/pilot`; 2026-12-30) is where an email to an
    instructor leads: the offer (free for a semester in 2027), what it asks in return, and a
    table of the open labs, read from the registry.
    - Its button is the contact form with a start filled in (`/contact?about=pilot`,
      `CONTACT_STARTS` in `lib/contact.ts`).
    - Its video is the private repo's (`pilot/pilot.ts`, `PILOT_VIDEO` in `lib/labs.ts`); without
      it the section isn't shown. It is a recording, so record it again when the H–R lab or
      the dashboard changes its look. A Worker's file is at most 25 MB.
  - `/labs/<lab>` (`$lab/index.tsx`) is a lab's own page, its title with no breadcrumb above
    it: its activities, each with "Start as a student" and its key, and what its `lab.ts`
    says students and instructors get. An unknown lab goes to `/labs`.
  - `/labs/<lab>/<activity>?step=…` (`routes/_lab/labs/$lab/$activity.tsx`) runs an
    activity on its lab's instrument.
    - **In the labs' frame**, whatever the lab: its `beforeLoad` gives the frame its
      `labShell`, the activity's title and the way back to its lab's page.
    - **Its search** is `step` (from 1, left out for the first; one past the last step is
      the report) and every key any instrument keeps, as plain values (`SEARCH_KEYS`):
      the route can't see its params when it reads its search. Each instrument parses its
      own (`parseSearch` in `hr/search.ts`, `parseLabSearch` in the others' `lab.ts`), since
      the `sel` boxes differ.
    - **`lab.instrument` chooses the loader and the view:** the H–R diagram, or the
      habitable zone's chart (`HzView`) and, for a step whose state says `view: "system"`,
      the system viewer (`SystemView`) on the system `q` names, the Sun's by default; or
      the scale of the universe (`ScaleView`), at the step's `scene`; or the star sizes
      (`StarSizeView`), at its `row` and what that shows. A
      system that can't be drawn says why, with the way back to the step
      (`LabSystemProblem`), not the viewer's suggestions, which lead out of the activity.
    - **An address with none of the instrument's state** (typed or trimmed) moves to the
      step's own link, so a step never opens on a view it didn't set.
    - An unknown activity goes to its lab's page.
- **A step** sets its instrument, says what to look at, and asks one question. Its link
  (`stepLink`) carries the step's whole state and nothing of the last one's, so a step opens
  the same from a link, a reload or the report.
- **Questions** (`engine.ts`): a choice, a prediction (shown beside the data's number, not
  marked), a number worked out from the page (right within a tolerance), a `task` the
  instrument checks (a box drawn, a star picked), and writing (kept, not marked). A task can
  name one of the instrument's tools to offer beside it (`LabTool`, such as "Draw a box").
  - **A step may ask nothing** (`look`, 2026-12-19): something to see before the next
    question. It counts in the steps, not in the report or the key.
  - **A prediction the next step answers** sets `later`, which says so in place of the data's
    number.
  - **A step may give a headline for its answer** (`answered`, 2026-12-20), which
    `LabHeadline` shows once the step is answered. The side card doesn't.
  - **A prompt can be a function of the situation** (`promptOf`), for text that gives the
    page's numbers. A key has no situation, so there it says that the page gives the text.
  - A typed number may be in words or powers of ten: "27 million", "2.7 x 10^7"
    (`parseNumber`).
- **Every checked answer is checked against the instrument's situation**, and every number an
  explanation gives is worked out there too. An activity holds no counts, so a catalog release
  can't make a step wrong. Where a key's prose says roughly what to expect ("about 140"), it
  was read off the page on 2026-11-30.
- **A lab on its own keeps its answers in the browser** (`useAnswers.ts`, `saved.ts`): in the
  page, and in the tab's sessionStorage under `arcosmos.lab.<lab>/<activity>`, so a reload
  keeps them and a shared lab computer forgets them with the tab. It sends nothing: only an
  activity opened from a professor's link does (The classroom, below). Students have no
  accounts. Each answer is kept as the text the student saw, so the report prints what was on
  screen.
- **An answer also carries `data`** (`AnswerData` in `engine.ts`), for a class's results: the
  number typed beside the instrument's, the box drawn, and for a task its `group`, the kind of
  answer it was ("Boxed the red dwarfs instead"). A group's wording names one kind of mistake,
  is always right or always wrong, and is what students are counted by, so a reworded group
  splits a class's count in two.
- **A report's step takes its text from its own state,** not the report page's. An instrument whose
  situation depends on the step (the planets lab's ringed planets) gives `LabActivity` a
  `situationAt`. Without it, that step printed "0 planets are ringed".
- **The report** is a document of its own, black on white, printed from a hidden iframe, so
  the student prints it or saves it as a PDF. It lists each step's question, answer, result
  and a link to its page.
- **The instructor's key is the same document with each step's full answer**, and only for an
  approved instructor (The classroom, below).
  - The keys are in each lab's `keys.ts`, which only `server/lab-keys.ts` reaches. It is
    server-only, and only server functions' handlers call it, so the browser's build drops the
    keys with them.
  - Check after changing that: `vp build`, then search `dist/client` for a key's text. Last
    checked on 2026-12-20: none there, the server's build has them, and the questions are in
    the browser's `lab-*.js`.
  - `labKey` (`server/labs.ts`) asks `GET /classroom` whether the session is an instructor's
    (`useKey` prints what it gives). Signed out, the page sends the visitor to
    `/sign-in?redirect=…`; someone who isn't an instructor is told how to become one.
  - An explanation shown after a right answer, and which choice is right, are in the browser's
    bundle: only the written keys are kept back.
- **The classroom** (`/classroom`, 2026-12-19, on the user's decision that professors need one
  place to assign labs and see what students answer, and that the results are anonymous unless a
  class asks for names). Its screens were mocked up first:
  [Claude Design canvas](https://claude.ai/artifact/26748G8WQs7iid3bLKog1S).
  - **The labs stay stateless. An assignment holds the state:** a link a professor makes for one
    class and one activity. Only work done through that link is sent and kept.
  - **The pages** (`routes/_classroom/`, `components/classroom/`, app label `classroom`):
    - `/classroom`: the classes, each assignment's figures (students who started, finished, the
      question missed most), and the one question worth going over in class (`insight.ts`: from
      5 answers, a third of them wrong, due within 14 days). With no class yet, it opens on adding
      them, not on the labs. **Classes are the top level, and every assignment is within one** (the
      user, 2026-12-31): anything that assigns a lab names its class, and with several classes
      the form has the professor choose, never choosing for them. So the classes page has no
      "Assign a lab" but each class's own;
    - `/classroom/labs`: every lab's activities, to preview, assign, or print the key;
    - `/classroom/assign/<lab>/<activity>`: the form, then the link to copy;
    - `/classroom/assignments/<id>`: one assignment's results, question by question, each
      student's **first** answer (what they thought before the lab told them anything), and how
      many got there in the end. A choice is bars, a number a histogram, a drawn box is drawn
      over the diagram, a task's mistakes are counted by `group`, and writing is listed whole.
    - The H–R diagram behind the boxes is a picture, `public/classroom/hr-stars.webp`
      (`scripts/build-star-picture.mjs`): the stars themselves are a 12 MB download. Draw it
      again when the diagram's opening view or the nearby-stars release changes.
    - Their layout is `ClassroomPage`, with a header of its own (`siteChrome: false`), and
      `Cover` for one thing to do beside a lab's drawing (the assign form, a student's link). All
      of it is made of the design system's parts, and what the dashboard needed first (`Select`,
      `LIST_ROW`, a card's `lg` size) was added there.
    - A 404 keeps the site's header, so an assignment that isn't there is a `ContentPage`, not a
      `ClassroomPage`, which would draw a second header.
  - **The dashboard isn't in the site's header** (the user's decision, 2026-12-22): it's for a few
    approved accounts. The header's link (dev only) is to the labs' home, as Labs, which pitches
    the labs to instructors and is where a student does one alone. Instructors reach the
    dashboard from:
    - the account menu's "Your classes" (`AccountMenu.tsx`, the phone's menu too), on either
      host, shown only once `GET /classroom/instructor` says the person is one
      (`server/instructor.ts`), asked once a page load and kept per user, a failure not kept.
      From the site it leads to the labs' host, where they sign in again;
    - `/labs` ("Open your classes") and each lab's page ("Assign it to a class").
  - **A student's link is `labs.arcosmos.space/a/<code>`** (`routes/a/$code.tsx`,
    `lib/assignment-codes.ts`), eight letters and digits written `k7qm-r2xd`. The dash also
    keeps it text in a query, where the router would read `23e45678` as a number.
    - The page names the class, the professor and the due date, and says what the professor will
      see. Starting makes a **sitting**: a random id only that tab holds, and nothing else about
      the student, but for their name in a class that asks for it (below).
    - The activity then runs at its usual address with `?a=<code>`, kept through every step. Its
      answers are kept apart, under `…@<code>`. Without a sitting the address goes back to the
      link's page.
    - **In a class without names, the report is how a student gets credit:** the name typed on it
      never leaves the browser, and the results can't say who answered what.
    - A student who opens the link in two tabs, or on two computers, counts twice.
  - **Student names are a class's option, off by default** (2026-12-20, the user's decision:
    `lab_classes.names`, migration 0027). For professors who give credit from the dashboard
    instead of collecting reports.
    - **On,** a student types a first and last name to start: no class list, email or account.
      Nothing checks it. They have nothing to hand in, and the link's page tells them so once every
      answer has arrived.
    - **The professor gets a Students tab** (`/classroom/assignments/<id>/students`): who started
      and finished, when, late or not, how many questions were right at the first try, and the list
      as CSV (`students.ts`). A student's own page (`…/students/<student>`) has each answer, first
      and last. It suggests giving credit for finishing (`creditAdvice` in `insight.ts`).
    - **The Questions tab never has a name.** Names come from endpoints of their own, by a
      `student_id` that isn't the sitting's: the sitting's id is what lets a browser add answers.
    - **Never grades** (the user's rule): no score, weight or grade is kept or shown. A professor
      keeps those in their own gradebook.
    - **A name goes, and the answers stay without it,** six months after that student started
      (`names.ts`, the API's daily cron trigger; past its time no answer gives it, whether or not
      the cron has run), or at once when the professor turns names off.
      `formal/models/student-names.tla.ts` checks that none is left by a student starting at that
      moment. A professor may also delete one student's answers, the name with them.
    - Students who started before names were turned on, or whose name has gone, are counted under
      the list. A tab whose class has stopped asking drops the name and goes back to the report.
    - The privacy policy, the link's page and the switch all say six months. Change them together.
  - **Sending an answer** (`useAnswers.ts`): one at a time, the first answer and the latest
    together with the number of tries, so it's safe to send twice or out of order: the API keeps
    the first once, and the latest only gives way to one with more tries. A failure is tried
    again, and a reload picks up what wasn't sent. `formal/models/class-answers.tla.ts` checks
    it. Once told the assignment is closed, the page sends nothing more until it's reloaded.
  - **Its API is `/classroom`, beside `/api/v1`** (`api/src/classroom/`), not in it: v1 is the
    public astronomy API, fixed until a v2, and this is one website's back end.
    - It takes the website's key only, is in no OpenAPI document or SDK, isn't cached, and its
      requests aren't recorded. It shares v1's sessions, limits per visitor and error shape. Its
      types reach the site through `api/rpc` (`classroomApi()` in `server/api.ts`).
    - Results are counted from the answers on each request. They come in no order that says who
      gave which, or when, and at most 500 different answers a question and verdict.
    - `LIMITS` (`schemas.ts`) bounds what one account can store.
  - **The database knows labs, activities and steps only by id** (migration 0026), since their
    questions are in the private repo. The site checks an id against the labs it has. So
    renaming a lab's, an activity's or a step's id orphans its answers: don't, once assigned.
  - **Instructors are approved by hand:** `pnpm ingest instructor <account> [--name "Dr. …"]
    [--school "…"]`, the account named by its id or its owner's email, once they have signed in.
    With no account it lists them; `--revoke` takes the dashboard away and keeps the classes.
  - **A closed tab loses a student's place, unless the professor lets the class finish later**
    (2026-12-30, the user's decision: chosen for each assignment, off by default, and may be
    revisited; `lab_assignments.finish_later`, migration 0034).
    - **Off,** the run is in the tab's sessionStorage, and the link's page says to do the lab in
      one go. **On,** it's in localStorage for 30 days after it last changed (`KEEP_DAYS` in
      `saved.ts`), so it's there in the same browser another day.
    - **The catch is a shared computer:** the next student to open the link sees the last one's
      work. The page offers to start as someone else, and to remove the work from the computer,
      and the professor is told before turning it on.
    - **Every tab shares a kept run.** Each change is made to what is stored at that moment, never
      to what the page last showed (`latest`), and a tab whose student has been replaced records
      nothing. `formal/models/kept-work.tla.ts` checks it.
    - A change of the setting reaches a student who has started when they next open the link's
      page (`moveSaved`).
    - The privacy policy and the link's page both say 30 days. Change them together.
  - **A closed assignment** takes no new students and no more answers, and can be opened again.
    The due date is shown, never enforced.
- A step's `id` names its saved answer, in the browser and in classes' results: don't reuse one
  for a different question.
- The step's text has no scroll box of its own: the card scrolls as a whole.
- **A new lab** is a folder under `frontend/private/labs/`, with its `lab.ts`, activities,
  `keys.ts` and card picture (a shot added to `build-lab-cards.mjs`). No route or list changes.
  - It needs an instrument with a lab interface.
  - A lab on a new instrument also needs its branch in the activity's route, and its search
    keys in `SEARCH_KEYS`.
- **Numbers in feedback and explanations** are printed by the engine's `rounded`: three
  significant digits, whole above a hundred, in words from a million. Until 2026-12-13 it cut what was below 1 to
  three decimal places, so TRAPPIST-1's 0.000553 L☉ printed as 0.001.
- **The labs' frame** (built 2026-12-13 on the user's choice of layout D on the Claude Design
  canvas [Scale of the universe: panel layouts](https://claude.ai/artifact/F3mpVcaLpu5kxtXTpznndK);
  its rows B and C are the alternatives to go back to). A lab takes the whole window, with no
  site header or footer, and floats its interface over the instrument's drawing.
  - **A layout route,** `routes/_lab.tsx` (pathless, id `/_lab`): every page under
    `routes/_lab/` renders in it.
    - Its `staticData.siteChrome: false` makes the root (`__root.tsx`) leave out the site's
      header and footer (`StaticDataRouteOption` in `router.tsx` types it), as the classroom's
      layout does.
    - A 404 keeps them, whoever threw it: the router marks the boundary `notFound`, or the
      root, which shows most 404s, `_notFound`.
    - A page names its lab and its way out in its `beforeLoad`'s context, `labShell`
      (`LabShellInfo` in `components/labs/shell/route.ts`). Route context must be
      serializable, so the exit link carries no search.
  - **The pieces** (`components/labs/shell/`), each placed by the page using it:
    - `LabFrame`, the frame. It gives an instrument the viewport's context (`ViewportScope`
      in `Viewport.tsx`), so ChainCanvas and HrCanvas run in it unchanged, and full screen
      (F). A `ViewportScope` may also give `controls`, a row for a visual's buttons
      (`ViewportControls`), as `LabActivity`'s card does. On a phone the steps pill reserves
      the top and the card the bottom (`useLabPiece`); on a wider screen they float, and
      `chrome` lists their boxes for notes to keep clear of.
    - `LabExit` and `LabFullscreen`, which the layout draws: ‹ Labs and the lab's name at the
      top left (a round ✕ on a phone), full screen at the top right. The way out may be as wide
      as the steps leave it (`--lab-exit` on the frame, by the steps' `place`); a longer name is
      cut short.
    - `LabSteps`, the steps pill: back, "Step N of M", the step's title (the page's h1), a
      segment per step, and Next (`finish` on the last, "Done" for the prototype). `after`
      names a page past the last step, an activity's report, which has no Next. Its `place`
      is `center` (the scale lab's tour, the star size lab) or `right` (beside a card: the
      H–R, habitable zone and scale labs).
    - `LabCard`, the step's card: `place` bottom left, bottom right, top right or in the
      `center` (the star size lab's report); a sheet across the bottom on a phone.
    - `NoteCard` and `NoteChip` (`LabNote.tsx`), notes on the drawing: cards with values on a
      wider screen, chips on a phone. The step's subject gets the larger (`lead`).
    - `LabDrawer`, a body's details: from the right (a sheet on a phone), not modal. Escape
      or × closes it, and focus goes back to what opened it.
    - Their look is `surface.ts` (`LAB_SURFACE`).
  - **An engine activity in the frame** is `LabActivity` (`components/labs/LabActivity.tsx`,
    the H–R diagram, the habitable zone's views and the scale lab use it):
    - the steps at the right (`ActivitySteps`, each answered step full, Finish to the
      report);
    - the card at the top right: `LabStepBody`, then what the instrument adds, a row for
      its `ViewportControls`, and what's picked. `LabFind` is a search box for it;
    - from a wider screen up, the drawing gets the frame's area left of the card and below
      the top row, measured, as a nested `ViewportScope`'s insets, so no planet or star
      hides behind the card;
    - nothing below the frame, no API calls sheet and no ? popover.
  - **A phone's layout below 48rem** (`md`, `useWide` in `LabFrame.tsx`), not `sm`: in a
    window snapped to half a laptop's screen, the cards covered most of the drawing.
  - **In a `short` window** (`useShort`, and `short:` in `styles.css`: narrower than that and low,
    as a laptop's zoomed to 200%, or a phone on its side), an activity's card takes the right
    half. Across the bottom it left the chart a strip 40 px high.
  - **A window with no room for a headline is `useCramped`** (2026-12-30): a small phone's, or one
    as low as a laptop's zoomed in. There a lab whose question is a headline (`LabHeadline`) uses
    `LabActivity` instead, or the two cover each other. The Kepler lab does. The star size and
    nearest and brightest drafts don't yet, and must before they open.
  - **A step's words start at their top** (`data-step-words`, `scrollToTopSelectors` in
    `router.tsx`): the router otherwise carries the last step's scroll over.
- **Accessibility** (ARC-37, 2026-12-29). The target is WCAG 2.2 AA, and every step must be
  doable with a keyboard alone. A new lab, step or drawing meets these:
  - **Every task has a keyboard way, on the page for everyone,** checked by the same code as a
    click's:
    - on a chart, `useChartKeys` (`apps/viewport/`): a cursor to pick with ("Pick with the
      keyboard", a `LabTool`) and a box to move and size (B, or "Draw a box"), each saying where
      it is through a live region. A box also takes two clicks, for whoever can't drag;
    - things to mark are toggle buttons under the question (`answerWith` on `LabActivity`:
      `MarkPlanets`, `MarkRinged`); on the scale lab's map, a list of named stars.
  - **Every drawing is given in words** (`described` on `LabActivity`, `useLabWords` for a lab
    whose question is the headline; each instrument's `InWords.tsx`): what a sighted student
    reads off it, in the axes' numbers. Never a count, a group's name or which side of a line a
    planet lies on where a step asks it. `crowding` says how full a place is, in words.
  - **The focus is never lost.** A new step takes it (`useStepFocus`), so does an answer's result,
    and a drawer or a tool gives it back. `NextStep` follows a result, shown when focused.
  - **What changes is said:** results and problems are in a live region that is there before its
    text, and a field names its question and its problem. What counts up isn't read out.
  - **Single keys** (F, B, 0) act only while the drawing has the focus.
  - **Never color alone,** text at 4.5:1 or more against what's really behind it (over a band or
    stars, a halo), targets of 24 px or more, and nothing lost at 320 px or with
    `prefers-reduced-motion`.
  - **Check it by doing it:** each activity from first step to report with Tab, Enter, Space and
    the arrows alone, then at 200% zoom. `labs/accessibility.test.ts` and
    `viewport/chartKeys.test.ts` hold what can be held without a browser.
  - **The page `/accessibility`** (`routes/accessibility.tsx`, on the site's host as `/privacy`
    is, linked from both footers and a student's link) says what works and what doesn't, for
    the open labs. It claims no conformance: no screen reader's user has tested the labs.
    Change it with the code, move its `CHECKED` date, and add a draft lab when it opens.
- **The scale of the universe** is the third lab, a draft, designed in the Claude Doc
  [Scale of the universe lab: design](https://claude.ai/artifact/WppMPQagUbaNiNuvrbSJg6). Its
  zoom from Earth to Betelgeuse, Betelgeuse in the Sun's place, the planets out to Neptune,
  the gulf to Proxima Centauri and the finale in the Galaxy run as a tour at `/dev/scale`
  (`routes/_lab/dev/scale.tsx`, 2026-12-13), in the labs' frame, a 404 outside development
  (`import.meta.env.DEV` in `beforeLoad`). Its scenes are `PROTOTYPE_SCENES` in
  `scale/prototype.ts`: the row's (`PROTOTYPE_CHAIN_SCENES`, 1 to 8), then the finale's.
  - **The two largest bodies on the frame have a note beside each** (`notePlaces` in
    `chain.ts`, `MAX_NOTES`, drawn by ChainCanvas with a leader line): its radius and how far
    across it is, so a scene notes its own pair (decided by the user on 2026-12-13: more was
    clutter). The scene's subject has the lead note, with its summary's first sentence and
    "How this was measured", which opens the drawer (its summary and `RadiusBlock`).
    - **No notes while the view moves** (the user's call, the same day: placed every frame,
      they jumped about). A flight, a zoom, a drag or a resize fades them out where they are,
      over 300 ms (`FADE_OUT_MS`). They're placed again once the view has held still for
      350 ms (`SETTLE_MS`), then fade in over 400 ms, so a note never moves while it shows.
    - **A step change fades the notes out as they are** (the user's call, the same day):
      they keep the scene they were written for (`noteScene` in ChainCanvas) until they're
      gone, then take the new scene's words (`notes(scene)` from the page). Swapped at once,
      the lead's text and size changed in the moment before it faded.
    - Each note tries places in order: under its body, beside it, above it (a speck's above
      its ring first), each also slid along its side past what's in the way while it still
      spans its body.
    - It never hides a body it could cover whole, where there's another place, and prefers
      open sky to another body's disk. It keeps clear of the frame's cards (`chrome`).
  - **It has two modes** (the user's decisions, 2026-12-19): the tour, which asks nothing, and
    the lab, which does. Both are `ScaleView`; handed a `lab` (`ScaleLab`) it runs an
    activity in `LabActivity`, the question in the card at the right.
    - **The tour stays at `/dev/scale`**, not a public app, until it's all fleshed out.
    - **The lab is a draft** (`/labs/scale`, the private repo's `labs/scale/`), for intro
      college astronomy: "How big?" over the row and Betelgeuse in the Sun's place, and "How
      far?" from the planets to the Galaxy, seven steps each. The user approved its questions
      as a first version.
    - **A step names its scene** by id (`SCENE_IDS` in `prototype.ts`), its only state. Two
      steps may share one. The arrow keys and Next move between steps, not scenes.
    - **The situation** (`situationOf` in `scale/lab.ts`) is the bodies, orbits, gulf and
      picked star as they're drawn, and `lab.ts` has the sums the questions ask for (the dip
      of a transit, a density ratio, which orbits are swallowed). Its one task,
      `pickSeenBefore`, wants a star whose light left it before a year.
    - **The card says what the tour says on the drawing** beside Neptune's ruler and, on a
      phone, under Betelgeuse's orbits and over the finale, where there's no room for both. On a
      phone the gulf keeps one fact, the years light takes.
    - **The drawing centers in what the card leaves.** The chain takes the insets. The Milky
      Way map's camera always looks at the middle of its canvas, so `GaiaFinale` reaches
      past the frame's other side, unseen: the left on a wide screen, the top on a phone.
      Lowering the camera's focus instead took it through the disk's plane on a phone.
    - The drawer opens from the left, so it doesn't cover the question.
    - Both activities were walked in headless Chrome on 2026-12-19, start to report, at
      1440 × 900 and as a 390 × 844 phone.
  - **In the tour, the card shows the scene's sentence** (`sentenceOf`), for the row's scenes
    only (1 to 5). Scenes 6 to 8 say what they show on the drawing, by what it's about (decided by the
    user on 2026-12-15: in the bottom left corner it was easy to miss): in a body's note,
    or as words on the drawing (`words` on ChainCanvas, `wordsIn` in `ScaleView.tsx`),
    white text that comes in a line at a time as the gulf's facts do.
  - **The camera is fixed for now** (the user's call, 2026-12-15, while the scenes are
    worked out; to be turned back on later). ChainCanvas's `free` is off: no scroll, pinch,
    drag or + − 0 moves the view, and only the steps (← →, the pill) do.
  - One canvas draws every body on one row at true relative size (`components/apps/scale/`),
    with the size comparison's shader generalized to any number of bodies (`chainFragment`,
    `startChain`, drawn back to front by radius). `sizes/outcome.ts` holds what a body is
    drawn as, for both.
  - A scene frames one body (`SOLO` frame heights in radius) or a pair, as the comparison's
    widest view does. A flight follows the body two scenes share: its scale eases on a log
    scale and its place on screen glides (`cameraAt` in `chain.ts`).
  - The row's gaps are twice the comparison's (`ROW_GAP`), so the next body stays out of the
    frame until its scene; `chain.test.ts` holds this at several aspects.
  - **Betelgeuse in the Sun's place** (scene 6, 2026-12-15): a third kind of scene,
    `orbits`, centers one body alone and draws the planets' orbits around it as rings,
    framed out to the orbit it names (Jupiter's at `ORBIT_FIT`, 0.42 frame heights).
    - **The orbits are the API's:** the loader asks `GET /objects/Sun/system` with the
      chain (`viewChain`'s `orbits`, app label `scale`), and each planet's semi-major axis
      is read as the system viewer reads it (`diagramPlanet`).
    - **The flight in** (at least `TURN_SECONDS`, 2.8 s) turns the view as it flies: the
      row's other bodies fade over its first half (`uAlpha` in `chainFragment`), and the
      orbits sweep in from the top, innermost first (`placeAt`, `orbitRings`). Flying back
      reverses it. The turn rides beside the camera (`Place`, not a `Camera` field), and a
      free move keeps it as far as it had got.
    - **A ring inside the body's surface is dashed**, an orbit it would reach past: Mercury
      to Mars for Betelgeuse, whose surface reaches 548 ± 38 million km, short of Jupiter's
      778 million. Each is a dark band under a light line (an SVG over the canvas), so it
      reads over the star.
    - **Each orbit is named on its ring** (`orbitLabels`), up and to the left first, or at
      the next angle that keeps it in the frame and clear of the cards and other names,
      outermost first, so where the rings crowd (a phone) the innermost go unnamed. The
      notes keep clear of the names.
    - **The body's lead note says** which orbits the surface would reach past, then how far
      it reaches and toward which orbit (`placeSentences`, its `says`), by `sunsPlace`
      (`sizes/article.ts`), which the size comparison's "What if it took the Sun's place?"
      paragraph uses too. The note adds its radius in km, and gives each orbit's distance in
      km ("Jupiter's orbit (778 million km)"), rounded as the size comparison's article
      rounds a length (`amount`): the lab uses no astronomical units (the user's call,
      2026-12-15). On a phone, where notes are chips, the same are words below the orbits
      (`placeFacts`).
  - **The Solar System's planets** (scene 7, 2026-12-15): the same kind of scene with the Sun
    in its own place (`body` is `sun`), every planet's orbit drawn, Neptune's marked
    (`mark: "Neptune"`) and the frame reaching out to it at `ORBIT_FIT` (`reach`).
    - **Why Neptune, not Earth** (the user's call, the same day): the scene was first Earth's
      orbit alone, to show what an au is, the one step where the chain zoomed in. Out to
      Neptune every step grows (about 6 times from scene 6), the Solar System's size joins
      the chain, and kilometers, a unit everyone knows, replace the au. Its title says "The
      Solar System's planets", not its edge: the Kuiper belt and the Oort cloud reach far
      beyond Neptune.
    - **The flight from scene 6** cross-fades the two bodies in the Sun's place (`placeAt`:
      one leaving fades over the flight's first half, one arriving from 35% to 85% of it),
      and a body slides only while it shows. The orbits stay (`Place.others` is 1 in any
      scene of orbits) and Neptune's comes in from beyond the frame as the view pulls back.
    - **Neptune's ring is drawn in the accent color**, with a ruler out to it labelled in
      raw kilometers, "4,498,000,000 km" (`rulerOf`, `kmCount` in `gulf.ts`: four
      significant digits, then zeros). The label is set larger than the orbits' names, here
      and across the gulf, and a size smaller on a phone, where the gulf's needs the room.
    - **Words beside the ruler say what it is** (`markFacts`): "4.5 billion km", Neptune's
      average distance from the Sun, about 30 times Earth's. `wordsPlace` (`chain.ts`) puts
      them outside the ring, so they never sit across the orbits inside it: to its right at
      the ruler's height, else its left, else below it (a phone), else above it. Only where
      none of those is clear (a 4:3 window), inside the ring under the ruler's middle.
    - **No notes:** a scene that marks an orbit notes no body (`notesIn` in
      `ScaleView.tsx`); the Sun's note only covered the orbits.
    - **A ring fades as it shrinks** (`RING_GONE` 2 px to `RING_FULL` 10 px), and a name as
      its ring does (`LABEL_GONE` 6 px to `LABEL_FULL` 12 px). Mercury's ring is faint at
      Neptune's scale and it goes unnamed, as Earth's and Venus's do on a phone; on the way
      to the gulf the rings shrink into the Sun's point instead of piling up.
  - **The nearest star** (scene 8, 2026-12-15, on the user's request: the distance in raw
    kilometers, then that even light takes over 4 years; no spacecraft or human travel
    times). A fourth kind of scene, `gulf`, frames the Sun and a star alone at their true
    distance apart, spanning 0.6 of the free area's width (`GULF_SPAN`).
    - **The star is off the row** (`Far`, `rowOf`'s `far`): placed its distance from the Sun,
      in solar radii, so nothing else is in between.
    - **Its distance is the one its object page uses** (`distanceMeasurementOf` in
      `lookup/summary.ts`): Proxima's is SIMBAD's parallax, 768.0665 ± 0.0499 mas. `gulfOf`
      (`scale/gulf.ts`) converts it with `@arcosmos/astronomy` to km (40,174,600,000,000)
      and light-years (4.24646 ± 0.00028), each rounded to its uncertainty. A star without
      one is a problem card.
    - **The flight there** takes at least 7 s (`GULF_SECONDS`). The other orbits fade and
      Neptune's shrinks into the Sun, the sky behind fades to black (`uSky` in
      `chainFragment`), and Neptune's ruler grows on a log scale to the star, its label
      counting the kilometers as it goes (`kmCount`), so the number lengthens: 4,498,000,000
      to 40,170,000,000,000. At rest the label is the distance rounded to its uncertainty,
      40,174,600,000,000 km.
    - **A title over the ruler says what it measures** (the user's call, 2026-12-15: without
      it the reader had to look up at the steps pill): "Distance to the nearest star", the
      scene's `ruler` in `prototype.ts`, over the ruler's label once the view is at rest, a
      second before the facts (`TITLE_LEAD_MS`). A note in its way lifts it (`liftedClear`):
      on a phone, the Sun's chip over its point. Where that would take it off the frame, it
      stays and the notes keep clear of it.
    - **At rest, the facts play once** under the ruler (above it where a card is in the way):
      "40 trillion km, about 8,900 times Neptune's distance from the Sun" (the orbit the
      scene before marked). Then a pulse of light runs the ruler in 0.7 s for each year light
      takes (`PULSE_MS_PER_YEAR`, about 3 s), counting the years, and the facts about light (`light`) follow 1.6 s apart
      (`FACT_STEP_MS`): "4.25 years: even light takes that long to cross it", with how long
      sunlight takes to reach Neptune (`lightTimeText`, 4 hours 10 minutes); then "4.25
      light-years": kilometers stop helping out here, so distances between stars are
      measured in light-years. The finale's distances are all in light-years from there on.
      That headline is to three digits; the star's lead note gives the light-years with
      their uncertainty and source (its summary). Coming back to the scene, or with reduced
      motion, they show at once.
  - **The finale** (scenes 9 to 11, 2026-12-15, `scale/finale.ts`, `GaiaFinale.tsx`): the
    Milky Way map's own pieces in a set sequence over two scenes, then the map itself.
    Nothing under `components/apps/gaia/` changed for it (the user's call: the map's
    engine stays as it is). It was two scenes at first; the user split the sequence in two
    the same day, and asked for the lines over the Galaxy.
    - **The sequence** (scenes 9 and 10, `SequenceDrawing`) draws with the map's camera,
      Milky Way, field loader and star layer, used as they are, but no input moves its
      camera. It is one timeline (`SEQUENCE`, `stageAt`): scene 9 holds at `hold`, and
      scene 10 carries on from there. Opened directly, scene 10 plays the whole of it.
    - **Scene 9, "Among the stars":** the same distance, shown to be in 3D.
      - **It opens where the gulf left off:** looking square across the line from the Sun to
        Proxima Centauri, the two spanning `GULF_SPAN` of the free area about its middle
        (`openingCamera`), only the two and the line between them, with its light-years.
        Then the sky comes in behind them.
      - **Then the camera swings round the Sun** (2026-12-15, on the user's report that the
        scene looked as flat as the gulf's): under "Here is the same distance in 3D space."
        (`SPACE_WORDS`), it turns 0.75 rad about the Sun (`SPACE_TURN`), the way that sends
        Proxima away, and rises to look down on the plane (`spaceCamera`, `turnTo`), over 5 s
        (`SEQUENCE.swing`). The stars behind slide past, which is what reads as depth.
      - **Rings a light-year apart** come in around the Sun as it rises (`RINGS_LY`, 1 to 4),
        level with the galactic plane, nearer parts brighter and thicker, drawn by the finale
        on a canvas of its own (`drawRings`). Proxima lies just beyond the fourth. Each is
        labelled on the side of the Sun away from Proxima (`ringLabelAt`), where there's room:
        the outermost and innermost claim theirs first, and on a phone a middle one may give
        way.
      - **The fit:** the Sun sits in the middle of the free area (`spaceFit`), raised only
        where its outermost ring would reach the band kept for the words below (a short
        window). The user found it in the top third at 1440p on 2026-12-15, when the rings
        were fitted above the words instead. The outermost ring spans 0.6 of the area's
        width. In a tall area (a phone) the camera looks down more and the rings take 0.86
        of the width (`spaceLook`), so their labels have room.
      - **It holds there swaying** (`HELD`): on round the Sun by up to 0.4 rad and back over
        50 s (`spaceDrift`), so the stars keep sliding without the layout moving far. The
        pull-back to the Galaxy starts from wherever it had swayed, the sway dying away
        (`driftCoast`).
      - **The line's labels keep to its sides:** the light-years on the upper left side, the
        names on the other, so they stay clear of the line and each other however it turns.
      - **Level at first:** the viewer's camera keeps the galactic pole up, so the line tilts
        by Proxima's latitude (1.9°). The drawing opens turned level with the gulf's line,
        and turns to the sky's own as the sky comes in.
      - **Proxima lifted at first:** at the field's exposure it is a faint red speck. It's
        drawn on a node of its own with its light lifted to a G ≈ 5 star's (`FOCUS_LIGHT`; a
        draw's alpha scales its light), settling to its own as its neighbors come in.
    - **Scene 10, "Our galaxy",** in stages:
      1. "And this is only the closest one.", in the first scene's words' place;
      2. the stars within 10 pc (`NEAR_PC`), Alpha Centauri among them, as the line and the
         rings go;
      3. a 16 s pull-back on the viewer's own path to its Milky Way view (`pullBack`,
         `galaxyEnd`), under "Our galaxy holds hundreds of billions of stars.", the Sun
         marked once it's a point;
      4. **before it turns,** a line drawn from the Sun to the center, labelled "27,000
         light-years" (the model's R0), under "The Sun is about 27,000 light-years from its
         center.";
      5. then a line across the disk through its center, ticked at its ends, "About 100,000
         light-years across": 30 kpc, where the model's disk fades out (`DISK_RADIUS`, 13 to
         17 kpc in `galaxy/shaders.ts`, half at 15).

      It then turns slowly, as the viewer does (`SEQUENCE.turn`).
      - **The disk is centered in the free area** (`galaxyEnd`, `galaxyFit`, 2026-12-15,
        on the user's report that at 1440p it touched the bottom with inches free above).
        The viewer's own Milky Way view aims at the galactic center, and a tilted disk's
        near half looks larger, so the disk sat low. The pull-back ends with its focus
        moved along the galactic pole under the center until the disk's outline (at
        `DISK_RADIUS`) is centered, at the viewer's distance unless the disk would then
        pass 0.92 of the area's height or 0.96 of its width (`GALAXY_FIT`; the width since
        2026-12-19, so the ends of the line across show on a phone). The focus stays on the pole
        through the center, so the slow turn keeps the disk where it is.
      - **The line across stays level as it turns** (`acrossEnds`, from the camera's yaw):
        the model's disk is round, so it's a diameter whatever the turn, and a line fixed to
        the disk would shorten to nothing turned toward the viewer. The line to the center
        turns with the Sun.
      - **Labels keep clear:** each sits off its line's middle on the side away from the
        other line, and the Sun's name on its far side from the center (`label` in
        `GaiaFinale.tsx`), moving round it as the Galaxy turns.
    - **Going back to scene 9** flies in to the two, as the swing left them, the lines and
      words fading at once, the neighbors as it nears, the rings, then the line between the
      two and the words returning at the end. Going on again replays scene 10 from the hold.
    - **How the neighbors come in last:** the field's nodes hold stars at every distance, so
      each node is split as it's uploaded (`splitNear`), its stars within 10 pc going to a
      node of their own, drawn at the neighbors' alpha.
    - **The map's own stars are the viewer's** (`finaleStars`): the nearby-stars catalogs'
      within 20 ly and Hipparcos's brightest. `viewNeighbors` (`server/scale.ts`) asks for
      them with the chain.
    - **Scene 11, "Explore the galaxy",** is the Milky Way map itself (`StarMap`), unchanged,
      in the frame.
      - The sequence's camera flies home to where the viewer opens (5 s). The viewer mounts
        under it, and the sequence's drawing fades away.
      - The card says what to do and holds the viewer's buttons. A picked star is named
        there, with its distance.
      - Going back flies out to the Galaxy again, its words and lines coming in as it
        arrives.
    - Its sky carries the viewer's credit (ESA/Gaia/DPAC, CC BY-SA 3.0 IGO). With reduced
      motion each scene opens at rest, the lines drawn.
    - Checked in headless Chrome on 2026-12-15 against the dev site and its octree, at
      1440 × 900, 1366 × 680, 2560 × 1300 and a phone's 390 × 844.
  - Its code is still in the client's main chunk, and its server functions (`viewChain`,
    `viewNeighbors`) answer in production, as the size comparison's does.
- **The habitable zone** is the second lab, planned in the Claude Doc
  [Arcosmos habitable zone lab: the plan](https://claude.ai/artifact/DHuWodswiMGhRBjEJo9mPU):
  a chart of every archive planet's starlight against its star's temperature, with the zone
  as a slanted band, and the zone as rings in the system viewer. Phase 1 (data and model) was
  built on 2026-12-13: the zone in `@arcosmos/astronomy`, the Sun's planets' orbits and the
  Sun's nominal values in the Solar System compilation, and `GET /exoplanets/all`. Phase 2,
  the zone in the system viewer, was built the same day (System viewer, above), and phase 3,
  the chart (`/apps/habitable-zone`, above). Both are public, and their styling waits on the
  labs' redesign.
  - **Phase 4, the lab itself, was built the same day,** and replaced the lab's Coming soon
    card:
    - its lab interface (`components/apps/hz/lab.ts`, with `testSituation.ts` for the
      tests of it and of the activities);
    - lab mode in the chart and the system viewer (above);
    - three activities in the private repo (`labs/habitable-zone/`): "Where is the
      habitable zone?" on the Sun's and TRAPPIST-1's systems; "Why the zone slants" on the
      chart; "Looking for another Earth" on the chart and Proxima Centauri's system.
  - **Its tasks:** every planet of a system in a zone, marked (`pickAllInZone`); a box
    around a group (`selectZone`, with the H–R lab's 70% and 60%); a pick in a zone
    (`pickInZone`); and a pick by stated rules (`pickByRules`, `RULES`).
  - **It runs in the labs' frame** (moved 2026-12-13 on the user's request, with no change
    to what it does): the steps pill at the top right, the step's card under it, the chart
    or the orbits beside. Not built: a test planet placed by hand.
  - Checked in headless Chrome on 2026-12-13 against the dev site: every task on its real
    view (Earth and Mars; TRAPPIST-1 e, f and g; a box holding all 18 rocky planets in the
    optimistic zone and nothing else; TOI-700 d and Kepler-186 f by the rules). Checked
    again in the frame the same day, on a desktop and a phone's screen: marking Earth and
    Mars, the box tool, Kepler-186 f found by the card's search and checked, the report,
    and a system that can't be drawn.
- **Measuring a star's size** is the fourth lab, a draft at `/labs/star-size` (2026-12-20), on an
  instrument of its own (`components/apps/star-size/`): a few stars in a row, each as wide as it
  looks from some distance. The pilot plan had it on the size comparison, which draws only two
  bodies and prints their sizes, the lab's answers (the user's call).
  - **A row and what it shows** are the state (`rows.ts`, `parseLabSearch`): `row` is the stars,
    `show` what's given of them, and `after` what's shown once the step is answered. The stars
    are Arcturus, Aldebaran, Sirius, Rigel and, alone, Betelgeuse.
    - `widths` as from Earth, `distances` too, `same` with every star at 100 light-years,
      `sizes` in Suns too; for Betelgeuse `errors`, and `range`, the widths its error allows as
      dashed circles.
    - **How wide a star really is isn't on the page until the step that asks is answered.**
  - **The move to 100 light-years** (`SAME_DISTANCE`; the user kept it on 2026-12-20): one scale
    of angles throughout (`scaleFor` in `model.ts`), so a star's drawn width changes only because
    its distance does, and from one distance the widths drawn are the stars' true ones. The first
    four then look about as wide as from Earth (22 mas at most, against 21). Betelgeuse would look
    ten times as wide as any of them, so it doesn't move. Other stars need a distance of their own.
  - **What it draws from** is the API's: the measured angle and the distance behind each star's
    derived radius (`measuresOf`), so the angle times the distance is the radius its page gives. A
    star without a measured angle is refused, and the page says so.
  - **It draws with the scale lab's renderer** (`startChain`) on a canvas of its own
    (`StarsCanvas.tsx`), the stars standing on one line so the labels stay put.
  - **The question is the headline over the stars** (`LabHeadline.tsx`, the user's call on
    2026-12-20), not in a side card: the words and the stars are all there is to the activity, and
    a card at the foot was out of the way.
    - Straight on the sky, at a page title's size; what it's worked out from under it, then the
      options or the field.
    - Once the step is answered, the stars move while the headline says what to watch for. The answer
      (`answered`) and its explanation come once they've stopped, so the stars give it first.
    - The headline keeps one height from step to step (`min-h`), or the row would jump: keep
      `ask` and `answered` under 42 characters.
    - **The labs don't agree yet:** the others keep their question in a card. The user may settle
      one position for all of them once all the labs are built, so don't move theirs before.
  - **"From angle to size"** (`angle-to-size`, OpenStax 18.3, seven steps): stars as wide as they
    look; Arcturus and Aldebaran, which look alike; Rigel and Sirius, which fool you; Rigel in
    Suns; what limits Betelgeuse's size (its distance); and why the textbook's number for it
    differs. The papers its last step rests on are in `activities.ts`.
    - Walked start to report in headless Chrome on 2026-12-20, from a 360 × 640 phone to
      2560 × 1300, with reduced motion and without WebGL. In a very short window Betelgeuse is
      drawn small at the written step.
  - **"Stars blocked by the Moon"** (`behind-the-moon`, OpenStax 18.3's subsection of that name,
    five steps, built 2026-12-20 while the user was away, not yet reviewed by them):
    - which of four stars the Moon can pass in front of, by each one's distance from the ecliptic
      (`show: "ecliptic"`, from its position through `@arcosmos/astronomy`'s barycentric mean
      ecliptic). Only Aldebaran, at 5.5°;
    - how long Aldebaran's light takes to fade, read off a light curve, as the Moon's edge covers
      it slowed down 100 times (`show: "moon"`, `Occultation.tsx`);
    - that time as an angle, at the Moon's mean rate against the stars (`moonRate` in `moon.ts`,
      from the sidereal month: 549 mas a second);
    - whether the Moon's widths agree with those from combining telescopes (`show: "methods"`,
      `Methods.tsx`): every JMDC limb-darkened width of the star with a bibcode and an error, by
      method (`widthsByMethod`, which skips what the API's radius skips);
    - why the method measures so few stars (written).
  - **The light curve is a simulation** from the Moon's most precise width of the star (1984,
    20.45 ± 0.3 mas): a uniform disk behind a straight edge (`lightAt`). A real curve also
    ripples, from diffraction at the edge, and the edge's real rate depends on where it meets the
    star and on Earth's turning. The page and the key say so.
  - **`moon` and `methods` are drawings of their own** (`isOwnDrawing` in `rows.ts`), not the row
    of stars, so the activities' rule that no step shows a size too soon doesn't apply to them.
  - Walked start to report in headless Chrome on 2026-12-20 at 1440 × 900 and as a 390 × 844
    phone.
- **Three prototypes** (2026-12-20, built by agents while the user was away, on the
  user's request for 2 or 3 of the pilot plan's labs; each a draft with one activity, its own
  instrument and server function). Each was reviewed by a second agent for its science and
  rules. **Kepler's and the planets lab opened on 2026-12-30,** on the user's decision, after a
  walk through both by mouse and by keyboard (ARC-33). Nearest and brightest is still a draft.
  - **The user kept both places for a question** (2026-12-30): a headline where the drawing is
    small and has room over it (Kepler), the side card where a chart needs the height (planets).
  - **Their card pictures are their own** (2026-12-21, on the user's report that all three
    showed the star size lab's): `build-lab-cards.mjs` draws each from a step of its activity.
    Its step card is shrunk to the frame's edge, not hidden: LabActivity gives the chart the
    room left of where that card starts.
  - **Kepler's third law** (`/labs/kepler`, `components/apps/kepler/`, `server/kepler.ts`):
    "Weighing a star by its planets", 8 steps, OpenStax 3.1, 3.3, 21.4. TRAPPIST-1's orbits
    animated beside a plot of year against distance, then the Sun's planets on log axes, then
    a³ ÷ P² as the star's mass in Suns. Its question is the headline (`LabHeadline`).
    - **A button pauses the orbits,** since they move by themselves (WCAG 2.2.2).
    - **It always draws TRAPPIST-1** (the route ignores `q`), since its steps name the planets.
    - **Step 7 is about a circularity:** the archive's distances in AU for TRAPPIST-1 (Agol
      et al. 2021) were worked out from the star's published mass, so a³ ÷ P² gives it back
      within 0.12%, closer than its own 2.6% error. The prompt's hint is a distance's own error,
      which cubed is the mass's.
      - **The right answer depends on that provenance,** so the step is asked only while the mass
        and every distance are that paper's (`notFromTheMass` in its activities; a step's
        `unasked` in `kepler/lab.ts`). Otherwise a card says why there's no question.
      - **An activity lists the planets it names** (`needs`). One that's missing gives the page
        that says why the orbits can't be drawn, instead of `planetOf` throwing.
  - **Nearest and brightest** (`/labs/magnitudes`, `components/apps/magnitudes/`,
    `server/magnitudes.ts`): "Bright doesn't mean near", 9 steps, OpenStax 17.1, 18.1 and 19.2. The 20 brightest stars by Hp
    (`GET /stars/bright`) and the 20 nearest (`GET /stars`) on one chart, in G throughout
    (Gaia's, else estimated from Hipparcos), by how bright they look, then by distance, then
    moved to 10 pc. Its question is the headline. A lab of its own rather than a fourth H–R
    activity, since the H–R diagram's axes can't show apparent brightness against distance.
    - **The 20 nearest are counted as the brightest are** (2026-12-28, after the lab review: CNS5
      gives some pairs one row and others two, and lists brown dwarfs):
      - a star within 1′ of a brighter one counts with it (Sirius B, 61 Cyg B, UV Cet);
      - brown dwarfs aren't stars, so Luhman 16 and WISE 0855-0714 aren't counted (`isBrownDwarf`
        in `model.ts`; the API types Luhman 16 a multiple star, so it is named there).

      They are then RECONS's 19 nearest systems, with Proxima Centauri apart, and end at tau Cet,
      11.9 ly. Seven are seen by eye. The server asks for `NEAR_SPARE` rows more.
    - No extinction correction, which matters for Rigel, Betelgeuse and Antares.
    - **α Centauri counts once in both lists** (2026-12-28, after the lab review: Hipparcos
      lists Toliman, α Centauri B, apart, so the brightest counted the pair twice and the
      nearest once).
      - The rule: a bright star within 1′ of a brighter one, the eye's limit, counts with it
        (`foldCompanions`, `EYE_SPLIT_ARCMIN` in `model.ts`). Toliman is 19″ from Rigel
        Kentaurus, and the `how-near` step says so under its question.
      - The server asks for 6 more of the brightest (`BRIGHT_SPARE`), so 20 remain.
      - So the 20 brightest by Hp are the textbooks' 20 by V, Deneb 20th. `how-near` is 3
        (Sirius, Rigil Kentaurus, Procyon).
      - Deneb joins `most-light`'s tie at Hipparcos's 1,412 ly (models of the star say about
        2,600).
    - **Sirius takes its bright row's G, from its V** (`starsOf` in `model.ts`, 2026-12-28),
      with that row's absolute G and distance, not CNS5's G from its saturated Hp. So it is
      G −1.51, 10.49 magnitudes and about 15,700 times brighter than Proxima Centauri, and
      1.39 from 10 pc (M_V 1.42). Its `sirius-proxima` step no longer accepts 10,000.
      Canopus's G is from its V too (`gSource` `v`).
  - **What planets are made of** (`/labs/planets`, `components/apps/planets/`,
    `server/planets.ts`): "Mass, size and density", 10 steps, OpenStax 21.5 and its Figure
    21.25. The archive's planets with both a measured mass and a measured radius (about 1,600)
    on a mass–radius diagram, with density lines and Zeng et al. 2019's composition curves
    (iron, Earth-like, rock, 300 K water) and Becker et al. 2014's cold hydrogen, as Zeng
    tabulates them (`models.ts`). It runs in `LabActivity`, the question in the side card.
    - The Sun's planets other than Earth and Jupiter aren't on the chart: the Solar System
      compilation holds no masses.
    - **Jupiter is at its mean radius** (2026-12-28, after the lab review): 69,911 km
      (Archinal et al. 2018), 10.96 Earths, not the IAU's nominal equatorial 11.21
      (`JUPITER` in `planets/data.ts`). Its spin flattens it, so the equatorial radius gave it
      7% too much volume: 1,408 Earths and 1.24 g/cm³, where NASA's fact sheet gives 1,321 and
      1.326, and NASA's density ratio failed `jupiter-density`. Earth stays the chart's unit,
      its nominal equatorial radius, as the archive gives radii, so the page's volume is 1,317.
      The scale lab's `earths-in-jupiter` works its volume out from both planets' equatorial and
      polar radii (`volumeRatio` in `scale/lab.ts`, `volumeRadiusKm` in `sizes/article.ts`):
      1,321, its answer now "1,300".
- **Not built yet:** questions a professor writes, the Questions tab's results to download, two
  professors sharing a class, LMS integration (Canvas and Google Classroom, which student names
  make possible), and billing.

`frontend/AGENTS.md` has Vite+ toolchain instructions. Read it before working in `frontend/`.

## Commands

Run from the repo root:

```sh
pnpm install
pnpm dev            # run both apps in parallel
pnpm dev:api        # api only
pnpm dev:frontend   # frontend only, on port 3000
pnpm build
pnpm deploy         # the API, the frontend and the monitor
pnpm test           # the API's suite, the monitor's and the npm packages' (pnpm --filter api test:watch to rerun on change)
pnpm check:packages # the rules between the npm packages, and that the API and apps use them
pnpm check:design   # that every page is made of the one design system (frontend/DESIGN.md)
pnpm check:contract # that the API breaks no client of the released one (The contract check)
pnpm check:data     # well-known objects' values against published ones (Checking the data)
pnpm check:models   # the formal models, in under a minute (`pnpm check:models map` for some)
pnpm changeset      # describe a change to an npm package, for its version and changelog
pnpm version-packages   # a release's versions: the changesets', then the Python SDK takes the SDK's
pnpm --filter api test:fixture   # the integration tests as CI runs them (The fixture database)
uv --directory packages/python-sdk run pytest   # the Python SDK's tests (and `run mypy`)
pnpm ingest <command>   # catalog ingestion; `pnpm ingest --help` lists commands
pnpm ingest:prod <command>   # the same against production, from ingest/.env.production
```

In `api/`, run `pnpm cf-typegen` after changing `wrangler.jsonc` to regenerate `CloudflareBindings`,
and `pnpm typecheck` to check the source and the tests. The same goes for `monitor/`, whose
types are `Env`.

## Operations

**Cost guardrails** (reviewed 2026-12-05, before the Gaia octree went to production).
Ordinary traffic is cheap: 100,000 visitors a month cost about $20-40. Abuse is what could run
up a bill: the site has no quota of its own, each visitor address may make 600 API calls per
10 s, and a Gaia-only lookup misses the response cache and costs 150-290 ms of CPU. So
`RL_GAIA` (API keys, above) allows each visitor 300 requests a minute that read the Gaia
tiles, and `RL_UNCACHED` 300 a minute that reach the database.

- **In the dashboard, not the repo:**
  - a Workers spending limit (Billing > Spend Management). At the limit new invocations are
    blocked, so the site and the API go down instead of the bill going up;
  - budget alerts, the only control that sees R2 and logs;
  - a WAF rate-limiting rule per address on arcosmos.space, leaving out `/assets/`. The WAF
    runs before the Workers, so a blocked request starts none.
- **Logs are billed by the GB** (Cloudflare Observability, since 2026-12-01). So the API and
  the site keep their invocation logs off (`observability.logs` in `wrangler.jsonc`) and
  keep their own warnings and errors. Every API request is in the requests dataset anyway.
- **The Gaia octree has a bucket of its own**, `arcosmos-octree`: a custom domain makes a
  whole bucket public, and `arcosmos-dev` holds the Gaia tiles. Its hostname,
  `octree.arcosmos.space`, needs:
  - a cache rule: cache everything (JSON isn't by default), query string out of the key, so
    `?anything` can't skip the cache and read R2;
  - a WAF custom rule (not a rate-limiting rule), Block on:
    `(http.host eq "octree.arcosmos.space" and (not http.request.method in {"GET" "HEAD"} or http.request.uri.query ne "" or not (starts_with(http.request.uri.path, "/gaia/") or http.request.uri.path eq "/robots.txt")))`.
    It refuses CORS preflights too, which the app never sends: its fetches are plain GETs;
  - Tiered Cache;
  - the bucket's CORS for the site and the labs' host (`ingest/octree-cors.json`);
  - its r2.dev address off.

  R2 is then read only on a cache miss, and transfer costs nothing. A made-up path under
  `/gaia/` still reaches R2 (one read, $0.36 a million past the free 10 million a month);
  the budget alerts watch for that. All of this was checked from outside on 2026-12-06.

**Database connections** (set 2026-12-06, after the resize to PS-80). Production is a
single-node PS-80: one vCPU and 8 GB of RAM, with a `max_connections` of 50. Three are
reserved for superusers, and PlanetScale's own services (Patroni, its exporter, PgBouncer)
hold about four more, which leaves about 43. Hyperdrive keeps the connections it opens, idle
between requests, up to each config's `origin_connection_limit`:

| Config | Binding | Limit |
| --- | --- | --- |
| `arcosmos-pg` (`02b0612c7663411895e7ee59b000407b`) | `HYPERDRIVE`, catalog reads | 25 |
| `arcosmos-pg-fresh` (`c2f228ae28d34860b1b32f5a441d2f9c`) | `HYPERDRIVE_FRESH`, keys and usage | 8 |

- **The two limits together stay below the database's,** with about 10 left for
  `ingest:prod` (one connection per command), migrations and the dashboard. Hyperdrive
  treats a limit as soft and can briefly pass it.
- **History.** On PS-20 (`max_connections` 25) the limits were 12 and 5, set earlier on
  2026-12-06.
- **Both were 60 before that.** The cached pool could take every slot, and the fresh one then
  couldn't open a connection. Every request looked its key up there then, so the whole API
  would have answered 503, cached answers included. (A customer's request still does; the
  site's key is kept per isolate now, `FirstPartyKeys`.) On 2026-12-04 `ingest:prod` was refused
  ("remaining connection slots are reserved for roles with the SUPERUSER attribute").
- **Idle connections after an ingest are Hyperdrive's** (user `pscale_api_…`), not
  ingestion's. An ingest retires the response cache, so for a while every request reaches
  PostgreSQL and Hyperdrive opens more. Within the limits that's harmless.
- **Read or change them** from `api/`: `npx wrangler hyperdrive get <id>`, and
  `npx wrangler hyperdrive update <id> --origin-connection-limit N`. Resizing the database
  changes its `max_connections`, so change these with it.
- **The server, not these connections, is the limit.**
  - PS-80 has 1 GB of shared buffers (`effective_cache_size` 3 GB) before a 39 GB database,
    so many uncached lookups still read from network storage. Its disk is PS-20's: every
    size has the same baseline, 3,000 IOPS and 125 MiB/s.
  - PS-20 was a quarter of a vCPU with 335 MB of shared buffers. The estimate there, not
    measured, was 5 to 10 uncached page views a second, sustained. PS-80 has four times the
    CPU, so perhaps 20 to 40 while the CPU binds, less if the disk binds first.
  - The load test (below) measures it. A response-cache hit for the site, or a page-cache
    hit, costs it nothing.
- **The ingest sets its own `work_mem`** (2026-12-06): `DATABASE_WORK_MEM` in
  `ingest/.env.production` (128MB for PS-80), applied to each ingest connection alone by
  `connect()` in `ingest/src/arcosmos_ingest/db.py`. The API's connections keep the
  server's default (27MB on PS-80, 11MB on PS-20). An identity sync or a SIMBAD load held
  PS-20's CPU at 100%, its sorts and hash joins spilling to temporary files. Production's
  value comes from that file alone, never from `ingest/.env` or the shell. Resizing the
  database is the time to change it, as it is for the Hyperdrive limits.

**Restoring the database** (ARC-22, written 2026-12-31 from PlanetScale's documentation; **not
practised yet**). The catalogs can be loaded again. Accounts, API keys, usage, billing, classes and
students' answers are only in production's PostgreSQL.

- **What there is to restore:** PlanetScale backs the database up every 12 hours and keeps each
  backup 2 days, with every change between them. So any moment from 2 days ago to 5 minutes ago
  can be restored. That is PlanetScale's default. A schedule that keeps backups longer would make
  the privacy policy's "within a few days" untrue.
- **A restore never touches production.** It makes a new branch, a database of its own in the same
  region, billed by the time it exists. Its roles are kept, with new passwords. PlanetScale says
  extensions are not restored: we need `pg_trgm`.
- **Deleting a branch deletes its backups,** and deleting the database deletes them all. So never
  delete the damaged branch until the restored one has been live for days.

**1. Stop what's doing the damage, and note the time (UTC)** just before it began. Run no ingest.

**2. Restore to a new branch.** In PlanetScale: the database, Backups, then Point-in-time recovery
with the branch `main` and that time (or a backup's Restore to new branch). Choose production's
cluster size, and raise the throughput if offered, which is what a large restore waits on.

**3. Check it.**

1. On the new branch's Roles page, reset the default role's password.
2. Put its connection string in `ingest/.env.production` as `RESTORED_DATABASE_URL`, on port 5432.
3. Run `pnpm ingest:prod restore-check` (`restore_check.py`). It only reads. It compares the copy
   with production and says it is whole or what is wrong. `--alone` reads only the copy, for when
   production can't be read.
   - A missing extension: `create extension pg_trgm;` on the branch, then check again.
   - It also lists what going back in time undoes, for step 4B.

**4A. Production works but lost some rows: copy them back.** Prefer this, since nothing else goes
back in time. With `psql`, `\copy (select …) to` a file from the branch and `\copy … from` it into
production, parents before children (`auth_user`, `accounts`, `account_members`, then `api_keys`;
`lab_classes`, `lab_assignments`, `lab_sittings`, `lab_answers`), in one transaction. Copy only the
rows that were lost: anything else missing from production may be something a person deleted.

**4B. Production is gone or can't be trusted: switch to the branch.**

1. **First do again what people had done since:** accounts and classes they deleted, names they
   removed and **keys they revoked are back, and those keys would work.** `restore-check` counts
   them while the old branch can be read. Delete and revoke them on the new branch, by the ids the
   old one lacks or has revoked. If the old one can't be read, tell the people with accounts.
2. `migrate` on the branch, if the time was before a migration: make it `DATABASE_URL` in
   `ingest/.env.production`, empty `RESTORED_DATABASE_URL`, then `pnpm ingest:prod migrate`.
3. Promote the branch to production, and on its Roles page reset the password of the API's role
   (`pscale_api_…`).
4. In Cloudflare's dashboard, under Hyperdrive, edit both configs (`arcosmos-pg`,
   `arcosmos-pg-fresh`) to the branch's host, user and password. Not with `wrangler`, which would
   put the password in the shell's history. The Workers name the configs by id, so nothing is
   deployed.
   - Then check that both kept their connection limits and that `arcosmos-pg-fresh` still has
     caching off (`npx wrangler hyperdrive get <id>`).
5. Look at the site, sign in, call the API with a key, and open a class. The monitor's emails say
   when its checks pass again.
6. Resend Stripe's events since that time from its dashboard, once billing is live.
7. Make the branch the default in PlanetScale's settings.

**5. Afterwards,** delete the branch if it isn't production, and empty `RESTORED_DATABASE_URL`. A
copy left behind keeps people's data past what the privacy policy promises.

**To practise:** steps 2, 3 and 5, with a time an hour ago. Time step 2, and write it here.

**Load testing** (`scripts/load-test.mjs`, 2026-12-06). It steps up the number of concurrent
clients, each sending requests back to back, and stops at the first step past a p95 latency
or a failure rate (`--help` lists the options). Mixes:

- `--target api --mix uncached`: objects nobody has looked up lately (random Hipparcos
  numbers, as the lookup page asks for them), cones and nearby searches at random places.
  Nearly all miss the response cache, so this finds the database's ceiling.
- `--target api --mix cached`: the same few answers, as a crowd on one page asks for them.
- `--target api --mix mcp` (2026-12-11): requests like `uncached`'s, as MCP tool calls to
  `/mcp`, which adds the endpoint's own work (the JSON-RPC, a server per call, the summary).
  A tool call answers 200 even when its route refused it, so each is counted by its route's
  status, which the tool's error carries. Its hit% is blank: the cache's header stays inside.
  Locally on 2026-12-11 it matched `uncached` (about 5 calls a second at 4 clients).
- `--target site --mix spike`: a few shared pages, which the page cache holds. From one
  machine the site's WAF rule and the per-visitor limits count every request as one
  visitor, so this checks the cached path, not the site's ceiling.

Local numbers say little about production: a stored star's lookup also reads its Gaia DR4
row from R2, which `wrangler dev` fetches through the desktop (about 1.3 s locally, against
0.25 s for a cone).

**Against production**, at a quiet time, never during an ingest, and before any outreach:

1. `pnpm ingest:prod client-key load-test` prints a first-party key once. With it, each
   request names a made-up visitor from 198.18.0.0/15 (RFC 2544's range for benchmarks), so
   the test is held to no quota and no per-visitor limit, as a crowd of real visitors isn't.
   Its requests are app `load-test` in the requests dataset (`blob5`).
2. `ARCOSMOS_LOAD_TEST_KEY=<key> node scripts/load-test.mjs --base https://api.arcosmos.space
   --production --mix uncached --out uncached.json`, watching PlanetScale's dashboard (CPU,
   memory, connections) as it runs. Then `--mix cached`, then `--mix mcp`.
3. Revoke the key afterwards. No command does it: in SQL,
   `update api_keys set revoked_at = now() where client = 'load-test' and revoked_at is null;`

Not yet run against production.

**The monthly refresh.** The API promises that SIMBAD and the NASA Exoplanet Archive are
refreshed once a month (Data freshness, in the OpenAPI description). The other catalogs are
fixed releases. From the repo root, against production:

```sh
pnpm ingest:prod simbad     # only what changed since the active release
pnpm ingest:prod nea        # a new snapshot of the archive
pnpm ingest:prod identity   # objects, identifiers and names from both, then new hosts' DR4 parallaxes
```

**Identity sync is fast after an edit to a curated file** (`names.toml`, `literature.toml`,
`solar_system.toml`; 2026-12-29), and full after a new release of a large catalog, or a change to
its code or to any SQL function. It decides by itself and logs why. The rules, and what a migration
that changes its rows must do, are in `ingest/README.md` (Object identity).

The response cache retires its entries by itself after an ingest. The monitor emails when either
catalog's active release passes 38 days (`MAX_AGE_DAYS` in `monitor/src/checks.ts`), a week after
the refresh was due.

**The monitor** (`monitor/`) runs every five minutes on a cron trigger and checks production from
outside, as a client would:

| Check | What it asks |
| --- | --- |
| `api` | A cone search at a random place, with its key, so the response cache can't answer and PostgreSQL is read |
| `site` | The lookup page for Sirius, which calls the API over the service binding |
| `object:<name>` | Mars, Betelgeuse, Proxima Centauri, TRAPPIST-1 e and a Gaia DR4 exoplanet candidate, from the API: that it answers, with a measurement from each catalog named for it (`KNOWN_OBJECTS`) |
| `errors` | How many data requests the API answered 5xx in 15 minutes, from the requests dataset (`arcosmos_requests`) through the Analytics SQL binding. At least 10, and 5% of all, fails |
| `fresh:simbad`, `fresh:nasa-exoplanet-archive` | Hourly: whether the active release is under 38 days old |
| `sdk-versions` | Hourly: whether npm's latest `@arcosmos/sdk` and `arcosmos` and PyPI's latest `arcosmos` are one version. A release reaches npm first and PyPI after an approval, so they may differ for 24 hours (`SDK_LAG_HOURS`), counted from the newest's publication |

- **The `object:` checks cover every catalog's record table** (2026-12-29). An API that reads a
  column a loaded release lacks breaks that table's objects and nothing else: the Sun's planets
  were down that way while Sirius loaded, and too few people asked for them to trip `errors`.
  - A new record table needs an object in the list, or the monitor's test fails.
  - They run every time, each with its own count of failures, but not while `api` fails, which
    says it for them.
  - Between deploys and ingests the response cache answers them, so they cost next to nothing.
    Both retire its entries, so a break from either shows within ten minutes. One from anything
    else, such as a table changed by hand, can stay hidden for up to 7 days.
- **Alerts:** a check that fails two runs in a row is emailed once, and once more when it passes
  again (`monitor/src/alerts.ts`). The state lives in KV. An email that can't be sent waits
  there too (`withUnsent`), and the next run sends it, whatever it finds by then.
  - **The `fresh:` checks and `sdk-versions` alone are emailed again every 7 days** while they
    fail (`REMIND_AFTER_DAYS`, 2026-12-29), as a reminder with the check's latest detail: a
    refresh or a release waits on a person, and one missed email meant silence.
- **History:** every result is also a data point in `arcosmos_probes`: index1 and blob1 the check,
  blob2 its detail, double1 1 when it passed, double2 the request's milliseconds.
- **Email:** sent with Email Service's `send_email` binding. That is free to a verified
  destination address. The sender, `monitor@arcosmos.space`, needs arcosmos.space onboarded to
  Email Sending. The domain had no MX records before that.
- **The 5xx query uses the Analytics SQL dialect,** not the Analytics Engine SQL API's: the table
  is `events.analyticsEngine.arcosmos_requests`, and COUNT is weighted by the sample interval
  itself. The binding always reads the real account, even under `wrangler dev`.
- **Without its secrets** (`ARCOSMOS_API_KEY`, `ALERT_TO`), a run only logs that it isn't set
  up. So deploying it before setup is harmless.

**Setting the monitor up, once:**

1. In the dashboard, add the address alerts go to under Email Routing's destination addresses,
   and verify it. Onboard arcosmos.space under Email Sending, which adds its bounce MX, SPF, DKIM
   and DMARC records.
2. `pnpm --filter monitor deploy`. Wrangler created the KV namespace on the first deploy and
   wrote its id into `monitor/wrangler.jsonc`.
3. `pnpm ingest:prod client-key monitor` prints the monitor's key once. It is a first-party
   key, so its requests count toward no quota and write nothing to the database.
4. In `monitor/`, `npx wrangler secret put ARCOSMOS_API_KEY` (that key) and
   `npx wrangler secret put ALERT_TO` (the verified address).
5. `npx wrangler tail monitor` shows the next run. To test an alert, put a wrong
   `ARCOSMOS_API_KEY`. The email comes within ten minutes, and the recovery email after the key is
   put back.

To try it locally, run `npx wrangler dev --test-scheduled` in `monitor/` with `--var` for the two
secrets, then request `/__scheduled`. Email lands in `.wrangler/tmp/email/`, and the 5xx query
reads production.

**The contact form** (`/contact`, linked from the header beside Pricing and from the footer)
emails a visitor's message to the site's owner. Built 2026-12-06.

- **The site's own Worker sends it** (`server/send-contact.ts`, called by the server function
  in `server/contact.ts`), through Email Service's `send_email` binding `CONTACT_EMAIL`, as the
  monitor sends alerts. The API isn't involved: every API route needs a key, and a message
  isn't data.
- **It goes to the secret `CONTACT_TO`**, a verified destination address, so it costs nothing
  and the address stays out of this public repo. The sender is `contact@arcosmos.space`, and
  the visitor's address is the Reply-To, so answering is a plain reply. Subjects start
  `[Arcosmos contact]`, for filtering.
- **Nothing is ever sent to the visitor's address,** so the form can't be used to mail anyone
  else.
- **Against spam:**
  - `RL_CONTACT` allows 3 messages a minute per visitor address, counted only for messages
    that would go;
  - a hidden honeypot field (`website`) drops a bot's message while answering as if it went;
  - each field has a length limit (`CONTACT_LIMITS` in `lib/contact.ts`, which the page and
    the server both check).

  Turnstile would be the next step if spam gets through.
- **Setting it up:** arcosmos.space onboarded to Email Sending and the address verified, as
  for the monitor (step 1 above), then `npx wrangler secret put CONTACT_TO` in `frontend/`.
  Until the secret is set, the form says it can't send and the Worker logs why.
- **Locally,** `CONTACT_TO` comes from `frontend/.dev.vars`. Nothing is really sent: the dev
  server logs each email, and writes its text under `frontend/.wrangler/tmp/email/`.

**The privacy policy** (`/privacy`, `frontend/src/routes/privacy.tsx`, written 2026-12-06 on
the user's decisions). Google's OAuth consent screen needs one on this domain, linked from the
home page; the footer links it on every page, and the sign-in page too.

- **Arcvos LLC runs Arcosmos** and is named as responsible for the data. Privacy requests go
  to `privacy@arcosmos.space`, a Cloudflare Email Routing address forwarding to the owner.
- **It describes what the code does,** so change it with the code, and move its `EFFECTIVE`
  date. Each of these needs a line there: a cookie or anything kept in the browser, a third
  party a page loads from (the fonts come from Google Fonts), a table or log holding
  something about a person, another sign-in provider or scope, and billing.
- **Cloudflare Web Analytics is on, for both hosts** (kept by the user on 2026-12-30). It is turned
  on in Cloudflare's dashboard, so nothing in this repo shows it: Cloudflare adds its script
  (`static.cloudflareinsights.com`) to each page, which reports to `/cdn-cgi/rum`.
  - **What it sends,** as seen in production that day: the page's address without its query, load
    times, and the browser and system. No cookie, and nothing kept in the browser.
  - **So never put anything private in a page's path.** A student link's code and an
    assignment's id are in theirs, and are reported.
  - The policy and the labs' summary for IT offices (a Claude Doc) both describe it. Turning it
    off, or adding another such service, changes both.
- **People delete their own accounts** (Deleting an account, above). For someone who writes
  instead, cancel any Stripe subscription, then do as `deleteRows` in `api/src/account/deletion.ts`
  does, in SQL, in one transaction and this order, since neither `api_keys.account_id` nor
  `accounts.personal_user_id` cascades:
  1. the account's `api_keys`, connections included (their `api_usage_daily` rows go with
     them);
  2. its `accounts` row (`account_members`, `account_usage`, how they found us, and an instructor's classes with
     their assignments and students' answers go with it);
  3. `user_id` set to null on any `auth_oauth_client` they registered, and `auth_verification`
     rows whose `value` holds their id deleted;
  4. the `auth_user` row (its sessions, `auth_account` rows, and apps' OAuth tokens and
     consents go with it).

  The policy promises an answer within 30 days.

**The terms of service** (`/terms`, `frontend/src/routes/terms.tsx`, drafted 2026-12-29, ARC-19)
hold the acceptable-use policy and the data's licenses. The user approved the text on 2026-12-30.

- **How a person agrees:** by signing in or using the API. The sign-in buttons say so
  (`AgreeToTerms`, on `/sign-in` and the signed-out `/account`), and the API's OpenAPI document
  names the page (`info.termsOfService`, and its Terms and licenses part). Both footers and the
  form that creates a key link it. Nothing records which version a person agreed to.
- **It describes what the code does,** so change it with the free plan's limits, what counts as a
  request, v1's versioning policy, a catalog's license, and deleting accounts. It must agree with
  the privacy policy. Its header lists these.
- **Set its `EFFECTIVE` date to the day it's deployed.** It promises people with accounts an
  email before a change that matters to them.
- **Left out until the owner settles them:** governing law, how disputes are settled, a cap on
  liability, an address for legal notices. It should be read by a lawyer.
- **Before a plan goes on sale,** it needs terms for paying and refunds. It says now that nothing
  is sold.

## The contract check

`pnpm check:contract` (2026-12-29, ARC-28) fails when this checkout's API would break a client of
the released one. It builds the OpenAPI document from `api/src` and compares it with
`scripts/check-contract/released.json`, in about 2 s, with no server, database or network. CI runs
it.

- **After each deploy of the API, commit `released.json` if it changed.** Until then, what the
  deploy added isn't protected.
  - `pnpm --filter api run deploy` runs `scripts/after-api-deploy.mjs` by itself (api's
    `postdeploy`). It waits until production serves this checkout's API, records the document
    it serves (`pnpm check:contract --update`, which refuses one that breaks the recorded one),
    then publishes the MCP Registry's listing if its version is new.
  - If that part fails, the API is still deployed: fix it, then `pnpm after:api-deploy`.
  - Don't dry-run a deploy with that command, since what follows would still run: use
    `npx wrangler deploy --dry-run` in `api/`.
- **Why production's document, and not master's:** a client can only depend on what is deployed,
  so a field stays free to change until then.
- **The rules** are in `scripts/check-contract/compare.mjs`, each with a test
  (`compare.test.mjs`):
  - a request may accept more, never less;
  - a response may gain fields, error statuses and codes, and values of an open enum. It never
    loses anything, nor changes a type, format, unit, nullability or closed enum;
  - an operation keeps its id, which the SDKs' `request` takes;
  - a schema keyword it doesn't know is an error, not a pass.
- **A break needs the owner's approval,** never an agent's own. It goes in
  `scripts/check-contract/approved.json`, as `{ "break": …, "reason": …, "approved": "<date>,
  <who>" }`, where `break` is the line the check printed. An approval lets through that break alone.
  One that matches nothing fails the check, and `--update` removes those a deploy released.
- **What it can't see:**
  - a changed meaning under the same name and type, so read a description's change as a contract
    change;
  - the Arrow streams' columns and the MCP tools' parameters, which contract tests pin instead
    (`openapi.test.ts`, `mcp.test.ts`), and the summaries the MCP tools give.

## Checking the data

`pnpm check:data` (2026-12-28, ARC-27) asks the API about 141 well-known objects and compares
what it says with published values: the Sun and planets, the brightest and nearest stars,
giants, white dwarfs, exoplanets, clusters, nebulae and galaxies.

- **Run it** with a key in `ARCOSMOS_API_KEY` against the local API, or `--base
  https://api.arcosmos.space` for production. About 40 s cold, a second or two cached; it exits
  1 on a failure. Run it after an ingest, an identity sync or a change to `derived.ts`.
  `--failures` prints only what's wrong, `--only sirius` one object.
- **What it checks** (`scripts/check-data.mjs`, `scripts/check-data/compare.mjs`): that every
  spelling finds the same object; its type, and an identifier or a position that tells it from
  a namesake; each expected value; and that every derived value and its error follow from its
  inputs, worked out again apart from the API's code.
- **What's expected is data**, `scripts/check-data/expected.json`: each value with its
  tolerance, its source and a note. The rules:
  - copy a value from a source you have open, never from memory, and prefer one the API
    doesn't copy itself. Where the API does copy the paper, a tolerance of 0 checks the copy;
  - set the tolerance from both errors and the papers' real scatter, never from the API's
    answer;
  - `open` marks a known disagreement that waits for a decision, naming it. It doesn't fail
    the run, but fails once the values agree, so the mark is taken out.
- CI runs its unit tests and checks the file's form (`node --test scripts/check-data/compare.test.mjs`), not
  the check itself, which needs the database.

## Formal models

`formal/` (2026-12-19) holds small models of what tests rarely catch: requests that answer
out of order, two people acting at once, a process killed halfway. TLA-ts (npm `tla`, pinned)
runs every order of events in a model and checks its rules in each. `pnpm check:models` runs
them all; `formal/README.md` says how to write one.

- **They came from a review on 2026-12-19 that found 16 problems,** most of them races. Each
  model is of one behaviour as it is now, and where that was wrong before, says how.
- **A pass is about the model, not the code.** Four models run the real code (`BudgetGovernor`,
  `ResolutionGovernor`, the monitor's `advance` and `withUnsent`). The rest are written by hand
  beside it: a change to the code changes nothing in them until someone updates them.
- **So each names its code** (`// @models <file> <name>`), and the check fails when a name is
  gone. After changing code a model names, read the model and update it.
- **Each has a control** (`// @control NAME=false breaks rule`): with that protection off, or a
  stricter claim, the rule must fail. Never weaken a rule to get a pass.
- **Write one** for new code whose result depends on the order things happen in, before or with
  the code.
- Not in CI so far.

## Testing the API

`api/test/` runs Vitest inside workerd, through `@cloudflare/vitest-plugin`, so tests see the
production runtime. The plugin's bundled workerd must support the compatibility date in
`wrangler.jsonc`. When that date moves, pin a plugin release whose workerd matches the one
`wrangler dev` uses. Tests call the Worker as a client would, with `api()` in `test/helpers.ts`.

**Keys in tests.** Every route needs a key, so each test file gets its own pair from
`test/fixture-keys.ts`: `TEST_KEY`, an ordinary key, and `CLIENT_KEY`, a first-party key.

- `api()` sends `TEST_KEY` unless the request sets its own `Authorization`.
- `apiWithoutKey()` sends no key.
- `test/setup.ts` (a `setupFiles` entry) inserts the pair before the file's tests, with an
  account for `TEST_KEY` on a plan of its own (`TEST_PLAN`). That plan's quota is out of reach,
  so suites that page through results never meet it, and its rate tier is `free`. Afterwards
  it deletes them, their requests, the account and the plan.
- **Signed-in people** come from `test/sessions.ts`, without a provider:
  - `signIn()` writes a user and a session and returns the cookie, signed as Better Auth signs it.
  - `asSignedIn()` sends that cookie with `CLIENT_KEY`, as the website does.
  - `deleteTestUsers()` removes them with their accounts, keys and usage.
  - Each test signs in its own person, so key limits and quotas never collide. Their accounts
    start on `free`; a test moves one to another plan with SQL.
  - `vitest.config.ts` fixes `AUTH_URL` (`https://arcosmos.test`) and `BETTER_AUTH_SECRET`.
- Without a database, `test/setup.ts` replaces the key lookup (`src/v1/key-lookup.ts`) with
  `vi.mock`, so the contract tests still get past authentication.
- `vitest.config.ts` raises every rate limit out of reach. A test of the limits swaps a binding
  for `fakeLimiter()` through `apiWithBindings()`. A test of the requests dataset swaps
  `REQUESTS` for `fakeDataset()`, which keeps the data points written to it.
- The Gaia tiles in tests are a fixture: `test/gaia-fixture.ts` gives a tiny build of real
  rows as the reader's store (`fixtureStore`) or as the Worker's bucket (`fixtureBucket`,
  bound with `apiWithBindings`). `test/fixtures/gaia-build.ts` is generated; it holds rows
  around Proxima Centauri and around a nearby star with no stored object.
- The response cache is live in tests and shared by every test file. A test that expects a
  miss asks for something no other test does, as `integration/cache.test.ts` does with a
  random cone.

- **`unit/`** tests pure logic: quantities and units, HEALPix cone coverage, references,
  identifiers, visitor addresses. No database.
- **`contract/`** tests the OpenAPI document (paths, references, no nullable shared components, no
  regex flags), every rejection made before data is read, and who may call what, including rate
  limits. No database.
- **`integration/`** reads the database `pnpm ingest` loads, through `DATABASE_URL` in
  `api/.dev.vars`. Without it these tests skip; `ARCOSMOS_TEST_NO_DB=1` runs the suite that way.
  CI runs them on the fixture database (below).
- **The test runner needs a Hyperdrive connection string even with no database.** It won't
  start without `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE` and `..._FRESH` set in
  the environment, even when no test connects. CI sets both to a port nothing listens on.
  `test:fixture` sets them itself.

### The fixture database

A small copy of the loaded database (2026-12-29, ARC-31), so CI can run the integration tests:
about 17,500 objects of 22 million, from the catalogs' own rows.

- **`db/fixture/selection.toml` says what's in it:** objects by name, cones of sky, and samples
  of the nearby-star, planet and candidate tables. Every object comes whole, with its catalog
  records, SIMBAD identifiers, host and planets. So does everything SIMBAD gives a proper or IAU name,
  and everything in the literature compilation and the curated names.
- **`pnpm ingest fixture-extract`** reads that list and the loaded database (`DATABASE_URL`, in a
  read-only session) and writes `db/fixture/catalogs.tar.xz` (about 5 MB, a CSV per table) in
  about a minute. The same database and list give the same bytes. It takes catalog rows only,
  never accounts, keys, usage, billing or classes.
- **`pnpm ingest fixture-load`** builds the database: every migration, then the rows through the
  loader's own code, then the real identity sync (`fixture.py`). Only the catalogs' rows are in
  the file, so what we derive from them can't drift from the code.
- **It's committed, not generated in CI,** since CI can't reach a loaded database. Its data's
  licenses are in LICENSING.md.
- **Its address is `FIXTURE_DATABASE_URL`, never `DATABASE_URL`.** Loading empties the database
  first, so it refuses one whose name doesn't end in `_fixture`, and one with tables that no
  fixture load made. The suite refuses a database no fixture load finished, or one loaded from
  another checkout's file or migrations.

**To run the tests on it** (one database per checkout, since loading replaces it):

```sh
export FIXTURE_DATABASE_URL=postgresql://user:password@localhost:5432/arcosmos_fixture
pnpm ingest fixture-load
pnpm --filter api test:fixture
```

**When a test needs rows it lacks:**

1. Add the object, cone or condition to `selection.toml`.
2. Run `pnpm ingest fixture-extract` where the full database is loaded, and commit both files.
   `ingest/tests/test_fixture.py` and the load fail until the two agree.

- A name added to `names.toml` or `literature.toml` needs step 2 too: its object isn't in the
  file yet.
- A new migration needs nothing: each load applies them all. Nor does a test that makes its own
  rows (accounts, billing, OAuth, classes).
- **Two branches that both extracted** conflict on the file. Merge `selection.toml`, then extract
  again.

**Never let a test pass by finding nothing:**

- A test whose data may not be loaded ends with `return missing('JMDC')`, which is an error on
  the fixture.
- One that can't run on the fixture calls `skipWithoutFullData(ctx, reason)`. Each run lists
  those with their reasons. Any other skip fails it (`test/skips-reporter.ts`), as does a test
  that asserts nothing. Prefer adding rows.
- **Skipped on it now:** the two tests of SIMBAD's magnitudes, since the database it was extracted
  from was harvested before `simbad.flux`. Extracting again after its next SIMBAD ingest brings
  the magnitudes in.

**What passes there but means less than on the full database,** so run the file there after
changing its code:

- `/stars/all` never fills a 50,000-row batch, so its keyset batches aren't crossed;
- the Pleiades has about 1,200 members of its 6,925;
- fewer names compete in completion and suggestions, and fewer objects in crowded cones;
- nothing says how fast a query is.

### Migrations on an empty database

Migrations 0017 to 0024 read columns of `simbad.basic` that only a SIMBAD harvest creates, so
an empty database stopped at 0017. An applied migration can't be edited (`migrate` checks its
hash), so `db/before/<migration>.sql` runs just before a pending migration of that name, in its
transaction. `db/before/0017_…` gives the placeholder view those columns. A database already past
0017, as production is, never runs it.

A new migration that reads what only an ingest creates should allow for its absence itself.

**CI** (`.github/workflows/ci.yml`) runs on every push to master and every pull request:

- the API's typecheck, and its unit and contract tests, without a database;
- the contract check (`pnpm check:contract`) and its own tests;
- the frontend's typecheck (after `build:types`), lint (`vp lint`) and tests (`vp test`);
- the design system (`pnpm check:design`; The design system);
- the monitor's typecheck and tests;
- the npm packages' rules (`pnpm check:packages`), typecheck, tests and build;
- the API's integration tests and ingestion's tests, on the fixture database and PostgreSQL 18,
  production's version (the `integration` job; it fails, never skips, without its database);
- the Python SDK's tests and mypy, on Python 3.11 and 3.13 (a job of its own).

Formatting (`vp check`) isn't checked yet: 12 frontend files fail it, and they need a commit of
their own (`vp check --fix`).

**Security advisories** (cleared 2026-12-28). `pnpm audit` must find nothing, development tools
included. The Security audit workflow (`.github/workflows/audit.yml`) runs it every Monday, apart
from CI, so a new advisory never blocks a push: its failed run is the report, which GitHub emails.

- **Fix one with a patched version:** update what brings the package in (`pnpm why -r <package>`),
  else add a narrow override in `pnpm-workspace.yaml` that says why and when it can go. Moving a
  package to `devDependencies` fixes nothing.
- **One with no fix, that doesn't reach what we deploy,** goes under `audit.ignore` in
  `pnpm-workspace.yaml`, by its GHSA id, with a comment giving the reason.
- **`vite-plus` and the `vite` override move together,** to one version (`frontend/package.json`,
  `pnpm-workspace.yaml`). It brings the frontend's Vitest too.
- **shadcn isn't installed:** it's a command-line tool (`pnpm dlx shadcn add`). The variants its
  components use are in `frontend/src/shadcn.css`.

**Conventions:**

- Check responses with `expectSchema()`, which also fails on fields the schema doesn't declare.
- Compare counts with SQL run in the test (`database()`), never with hardcoded numbers, because
  SIMBAD updates change them.
- Check paging with `allPages()` against a single large page.
- Cone results are compared with a brute-force scan of every position.
- A new integration test must pass on the fixture database too (above).
