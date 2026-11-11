# Arcosmos

A modern, unified API and research platform for astronomical data. Full business context lives in
[BUSINESS_PROPOSAL.md](BUSINESS_PROPOSAL.md). Read it before making product or scope decisions.

## The idea

Public astronomical data is spread across NASA, ESA, SIMBAD, VizieR, Gaia, and many smaller archives.
Using it means learning ADQL/TAP and each archive's schema, then reconciling identifiers, units, and
formats by hand. Arcosmos hosts the major catalogs on its own infrastructure and exposes them through
one API, handling source discovery, query translation, retrieval, normalization, cross-matching, and
enrichment.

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

- **Own the data layer.** Depending on live upstream queries leaves us exposed to their rate limits
  and availability, so the major catalogs are downloaded and hosted on our own systems. Use existing
  standards (TAP, ADQL, Cone Search, DataLink) where they help, and complement scientific
  infrastructure rather than competing with it.
- **Scientific accuracy comes first.** Preserve measurement uncertainties. Never silently drop or
  round them during normalization.
- **Every value is traceable.** Keep provenance and source attribution through the whole pipeline so
  results are reproducible.
- **One consistent shape.** Canonical object identity, and consistent schemas, units, and formats
  across providers.
- **Keep upstreams out of the request path.** Ingestion from providers must be reliable, and queries
  run against our own data with intelligent caching and optimization.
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

- **TanStack Start on Workers** is the frontend, chosen for SSR and SEO. Hono is the real API layer.
  Server functions stay thin: they call Hono via RPC and relay the result.
- **We host the major catalogs.** Gaia, NASA Exoplanet Archive, SIMBAD, and frequently used VizieR
  catalogs are downloaded and loaded into our own systems, because otherwise upstream rate limits and
  availability would limit us. Whether to fully host smaller or less frequent databases is decided
  when we reach them.
- **No Go to start.** Everything is TanStack Start and Hono. Introduce Go only once CPU intensity is a
  real bottleneck or Go would be a drastic benefit.

```text
Browser                         External API clients
   |                                    |
TanStack Start (SSR on Workers)         |
   |  RPC                               |
   +----------------+-------------------+
                    |
Hono API on Cloudflare Workers (single API entry point)
        |
        +-- PostgreSQL      identity, aliases, metadata, provenance
        +-- Cloudflare R2   raw catalogs, Parquet, data products

Background:  ingestion jobs, coordinated by Cloudflare Queues
             hosted catalogs -> R2 -> normalize -> PostgreSQL / Parquet
Later:       Go services, DuckDB or other analytical engine, Redis / Valkey, advanced spatial indexing
```

| Layer          | Proposed                                 | Responsibility                                                |
| -------------- | ---------------------------------------- | ------------------------------------------------------------- |
| Frontend       | TanStack Start on Workers, React, TanStack Query | SSR, SEO, and presentation; no business logic         |
| API layer      | Hono on Cloudflare Workers               | Auth, API keys, validation, rate limits, metering, domain logic |
| Heavy compute  | Database and background jobs for now     | Go only when CPU is a real bottleneck                         |
| Ingestion      | Batch jobs (TypeScript or Python)        | Downloading, normalizing, and loading catalogs                |
| Relational DB  | Managed PostgreSQL                       | Objects, aliases, catalog metadata, provenance, accounts      |
| Object storage | Cloudflare R2                            | Immutable source files, Parquet, exports                      |
| Analytics      | DuckDB, if justified                     | Large catalog queries over Parquet                            |
| Cache          | None at first                            | Cloudflare Cache, then Redis/Valkey when justified            |
| Queue          | Cloudflare Queues or equivalent          | Coordinates background jobs; does not do the computation      |

### Core design ideas

- **Upstreams are ingestion sources.** Requests run against our own hosted data, not live archives.
  A smaller database we choose not to host can be reached as a throttled upstream fallback.
- **One public API.** The frontend (through server functions and RPC) and external developers use the
  same versioned API (`/api/v1/objects`, `catalogs`, `sky`, `queries`, `projects`, `account`,
  `api-keys`). It must not reveal internal services or upstream providers.
- **Hono stays light.** With no Go service, Hono reaches PostgreSQL directly, likely through
  Hyperdrive. Expensive work belongs in database queries, precomputed indexes, and background jobs,
  not in request handlers.
- **Raw and normalized stay separate.** R2 keeps source files so tables and indexes can be rebuilt,
  where licensing permits. Respect upstream terms, rate limits, and redistribution conditions.
- **Each store has one job.** PostgreSQL, R2, DuckDB, and Redis are not interchangeable. Not every
  large catalog belongs in PostgreSQL.
- **Long work is asynchronous.** Bulk queries, exports, and cross-matches run as jobs with IDs,
  status, retries, and stored results. They must never block ordinary API requests.
- **Caching is only an optimization.** Correctness cannot depend on it. Keys include the catalog
  version, and private data never enters shared caches.
- **Large results use cursor pagination,** never large OFFSETs.

### Data model and ingestion

Keep these concepts distinct:

- `astronomical_objects`: canonical entity with a stable internal ID independent of any catalog.
- `object_identifiers`: normalized aliases with confidence. Resolution is a first-class subsystem,
  not string comparison.
- `catalogs` and `catalog_releases`: every result must trace back to a specific release.
- `catalog_records`: source rows. Large catalogs may live in Parquet instead of PostgreSQL.
- `measurements`: value, unit, uncertainty, source, and observational context. Don't imply that
  measurements from different sources are interchangeable.

Identity can be ambiguous, so the model keeps competing candidates, confidence, and match method.
Coordinate matching must account for frame, epoch, proper motion, and positional uncertainty.
HEALPix is the likely basis for sky partitioning.

Ingestion is resumable, idempotent, and versioned: discover release, download, store raw in R2,
validate, normalize, load to staging, build indexes, validate again, then publish atomically. Never
overwrite an active catalog during an import. Bulk loads exceed what a Worker can do, so they need
batch compute outside Workers. Where that runs is still open.

### Proposed roadmap

1. **Core:** TanStack Start app, Hono API, PostgreSQL, R2, object and identifier schema, one or two
   ingestion pipelines, basic resolution, standard response format.
2. **Catalog expansion:** more catalogs, release management, provenance, coordinate lookup, basic
   spatial search.
3. **Processing:** dedicated ingestion jobs, cross-matching, async queries, analytical engine if
   justified. Add Go here only if CPU has become a real bottleneck.
4. **Production API:** API keys, metering, rate limits, public docs, observability, cache.
5. **Scale:** partitioning, replicas, and new services, driven by measured workloads.

**Open decisions**, to settle with real imports and benchmarks: PostgreSQL provider, spatial indexing
(PostGIS or HEALPix), analytical engine, cache, ingestion language and runtime, job coordination,
catalog partitioning, resolution strategy, shared versus per-catalog tables, and which smaller
databases to host.

**Not built yet:** TanStack Query is not installed, and PostgreSQL, R2, and ingestion don't exist.

## Repo layout

pnpm workspace (`pnpm@12`) with two packages, both deployed to Cloudflare Workers. Both are still
unmodified scaffolds, so none of the above is implemented yet.

| Path        | Stack                                                                 |
| ----------- | --------------------------------------------------------------------- |
| `api/`      | Hono on Cloudflare Workers, managed with Wrangler                     |
| `frontend/` | TanStack Start, React 19, Tailwind 4, built with Vite+ (`vp`, not `vite`) |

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
```

In `api/`, run `pnpm cf-typegen` after changing `wrangler.jsonc` to regenerate `CloudflareBindings`.
