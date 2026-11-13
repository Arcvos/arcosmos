# Arcosmos

A modern, unified API and research platform for astronomical data. Full business context lives in
[BUSINESS_PROPOSAL.md](BUSINESS_PROPOSAL.md). Read it before making product or scope decisions.

## The idea

Public astronomical data is spread across NASA, ESA, SIMBAD, VizieR, Gaia, and many smaller archives.
Using it means learning ADQL/TAP and each archive's schema, then reconciling identifiers, units, and
formats by hand. Arcosmos hosts the most-used data on its own infrastructure, fetches the rest on
demand, and exposes everything through one API, handling source discovery, query translation,
retrieval, normalization, cross-matching, and enrichment.

> The opportunity is not to own astronomical data. It is to become the easiest and most powerful way
> to access and work with it.

Target developer experience:

```ts
await astro.stars.nearby({ target: "Proxima Centauri", radius: "10 ly" });
await astro.stars.planets({ target: "TRAPPIST-1" });
await astro.exoplanets.search({ distanceMax: "50 ly", habitabilityCandidate: true });
await astro.objects.get({ name: "Andromeda Galaxy" });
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
- **The full-sky Gaia load waits for DR4.** Gaia DR4 is due December 2, 2026, its source list is
  independent of DR3, and bulk Parquet in a HATS variant is planned. Prototype on a few DR3 tiles now,
  review the DR4 format before the full load, and give every release its own namespace.
- **SIMBAD is harvested, not queried per request.** It has no bulk download, and request-time TAP
  queries would hit its rate limits at scale. `pnpm ingest simbad` harvests its TAP service once in
  full, then only what changed (about 5% of objects a month), into PostgreSQL. SIMBAD is ODbL 1.0, so
  this is permitted with attribution (see the ODbL note under Open decisions).

| Tier               | Data                                                                       | Where                          |
| ------------------ | -------------------------------------------------------------------------- | ------------------------------ |
| Hosted in full     | NASA Exoplanet Archive, nearby stars, alias index, SIMBAD (objects, identifiers, types, hierarchy), popular small VizieR catalogs | PostgreSQL |
| Hosted as a subset | Every Gaia row, 27 columns including errors and correlations               | R2, HATS Parquet               |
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
- **Caching is only an optimization.** Start with the Cache API on rolling 7 to 30-day TTLs, and keep
  KV for name-to-ID lookups. Correctness cannot depend on it. Keys name the data release (`gaia-dr3`,
  not `gaia_v1`), and private data never enters shared caches.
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
   Archive ingestion, Gaia prototype on a few DR3 tiles, basic resolution, standard response format.
2. **Catalog expansion:** full-sky Gaia subset once DR4's format is reviewed, nearby-stars table,
   popular VizieR catalogs, release management, provenance, coordinate lookup, cone search.
3. **Processing:** dedicated ingestion jobs, cross-matching, async queries, analytical engine if
   justified. Add Go here only if CPU has become a real bottleneck.
4. **Production API:** API keys, metering, rate limits, public docs, observability, cache.
5. **Scale:** partitioning, replicas, and new services, driven by measured workloads.

**Open decisions**, to settle with real imports and benchmarks: PostgreSQL provider, PostgreSQL
spatial indexing (PostGIS or HEALPix), analytical engine, where ingestion runs, job coordination,
resolution strategy beyond shared IDs, and which VizieR catalogs to host. Also how to meet SIMBAD's
ODbL share-alike term: a database derived from SIMBAD that we make public, which includes the alias
index once SIMBAD identifiers are mixed in, must also be offered under the ODbL (likely as periodic
dumps). Keep `source_catalog_id` on every row so the SIMBAD-derived part stays separable.

**Settled by building:** ingestion is Python (`ingest/`); hosted catalogs get one table per release
behind a view; the Gaia subset's columns and file layout are in ARCHITECTURE_PROPOSAL.md section 7.2;
SIMBAD is harvested over TAP with deltas by `update_date` (`ingest/src/arcosmos_ingest/sources/simbad.py`).

**Unconfirmed, ask ESA and CDS directly:** Gaia's limits for authenticated accounts. SIMBAD's
license is settled (ODbL 1.0, stated on its homepage), but tell CDS about the harvest and ask
whether they offer a bulk dump or the replication feed their mirrors use.

## Repo layout

pnpm workspace (`pnpm@12`) with two Workers packages, plus a Python ingestion project.

| Path        | Stack                                                                 |
| ----------- | --------------------------------------------------------------------- |
| `api/`      | Hono on Cloudflare Workers, managed with Wrangler. `src/gaia/` reads Gaia tiles from R2 |
| `frontend/` | TanStack Start, React 19, Tailwind 4, built with Vite+ (`vp`, not `vite`) |
| `ingest/`   | Python (uv): catalog loads, SIMBAD harvest, identity sync, Gaia tile builds. See `ingest/README.md` |
| `db/`       | PostgreSQL migrations, applied by `pnpm ingest migrate`               |

The API has no public endpoints yet; `/internal/gaia/*` are prototype benchmark routes, enabled
only when `INTERNAL_TOKEN` is set.

`frontend/AGENTS.md` has Vite+ toolchain instructions. Read it before working in `frontend/`.

## Commands

Run from the repo root:

```sh
pnpm install
pnpm dev            # run both apps in parallel
pnpm dev:api        # api only
pnpm dev:frontend   # frontend only, on port 3000
pnpm build
pnpm deploy
pnpm ingest <command>   # catalog ingestion; `pnpm ingest --help` lists commands
```

In `api/`, run `pnpm cf-typegen` after changing `wrangler.jsonc` to regenerate `CloudflareBindings`.
