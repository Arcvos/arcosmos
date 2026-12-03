# Astronomical Data Platform
## Technical Architecture & System Design

**Document status:** Initial architecture proposal  
**Version:** 1.2  
**Purpose:** Technical foundation for an astronomical data aggregation, normalization, indexing, and API platform.

## Decisions since version 1.0

The sections below have been updated to reflect these decisions.

1. **Frontend runtime:** TanStack Start on Cloudflare Workers, chosen for SSR and SEO. Hono remains the real API layer. TanStack Start server functions are thin relays that call Hono via RPC.
2. **Tiered data hosting:** Storing terabytes at the start is not financially sensible, so data is held in three tiers. Hosted in full in PostgreSQL: the NASA Exoplanet Archive, a nearby-stars table, the alias index, SIMBAD's objects, identifiers, types and hierarchy, and popular small VizieR catalogs. Hosted as a subset on R2: every Gaia DR3 row with 33 columns, as HATS Parquet. Fetched on demand, throttled and cached: other Gaia columns, SIMBAD measurements and bibliography, names newer than the last SIMBAD sync, and long-tail VizieR catalogs.
3. **No Go at the start:** The application is TanStack Start and Hono only. Go is introduced only when CPU intensity becomes a real bottleneck or Go would bring a drastic benefit.
4. **Gaia releases:** The DR3 subset is hosted in full now, built from the public HATS copy of DR3 on AWS Open Data. SIMBAD took about 2 months to cross-identify Gaia DR2 and over a year for EDR3, so DR3 identifiers stay the ones in use for a while after DR4. Gaia DR4 is due on 2 December 2026 and its source list is independent of DR3. It goes into its own namespace once a bulk format is published (the release documentation lists only TAP and DataLink so far), and its `dr3_neighbourhood` table links its sources to DR3's, and so to SIMBAD, from release day.
5. **SIMBAD is harvested, not queried per request:** SIMBAD has no bulk download, and per-request TAP queries would run into its rate limits (about 5 to 10 queries a second, with temporary bans) once traffic grows. Its core is small (about 22 million objects and 70 million identifiers, roughly 20 to 25 GB in PostgreSQL) and published under the ODbL, so it is harvested once in full and then kept current with deltas (Section 10, "SIMBAD sync"). Upstream load then follows SIMBAD's rate of change, not our traffic. In November 2026 a cybersecurity incident at CDS took SIMBAD's main site offline while the Harvard and IDIA mirrors kept serving (with data up to 14 October), which shows why we host SIMBAD ourselves.

---

# 1. Project Overview

The system is a unified astronomical data platform that consolidates information from multiple astronomical catalogs, databases, and external APIs into a consistent, queryable interface.

The platform should make it easy to:

- Search for astronomical objects by common name, catalog identifier, or sky coordinates.
- Resolve aliases and identifiers across different astronomical databases.
- Retrieve normalized information from multiple astronomical sources.
- Perform spatial searches, including cone searches and coordinate-based queries.
- Explore object properties, measurements, classifications, and associated observations.
- Access consolidated astronomical data through a public REST API.
- Support both interactive frontend exploration and programmatic access.
- Eventually support computationally expensive queries and large-scale catalog analysis.

The primary data sources initially under consideration include:

- Gaia
- SIMBAD
- NASA Exoplanet Archive
- VizieR catalogs
- Additional astronomical catalogs and survey databases as the platform develops.

The architecture should prioritize data correctness, provenance, extensibility, query performance, and operational simplicity.

A core architectural principle is that the platform should own its data-access and normalization layer rather than depend on live requests to upstream astronomy services for every user interaction.

# 2. Architectural Principles

The system should follow these principles:

1. **Own the data layer where it counts.** Data is held in three tiers: small catalogs and SIMBAD's core hosted in full, a Gaia subset hosted on R2, and everything else fetched on demand. Common queries do not depend on upstream services, and terabytes are not stored at the start.
2. **Separate raw data from normalized data.** Preserve source information and provenance while maintaining a consistent internal representation.
3. **Separate API orchestration from computational workloads.** Lightweight HTTP operations should not be coupled to expensive astronomical processing.
4. **Expose one consistent public API.** Both the frontend and external developers should consume the same API contract.
5. **Use the right storage engine for each workload.** Relational metadata, analytical catalog queries, object storage, and caching have different requirements.
6. **Design ingestion to be repeatable.** Catalog imports should be resumable, versioned, validated, and idempotent.
7. **Optimize based on real query patterns.** Avoid premature infrastructure complexity.
8. **Preserve reproducibility.** Results should be traceable to their original catalog, release, and ingestion version.

# 3. High-Level Architecture

The proposed architecture uses Cloudflare as the public-facing infrastructure layer, TanStack Start on Workers for the server-rendered frontend, Hono as the API layer, PostgreSQL for aliases, small hosted catalogs, and metadata, R2 for the Gaia subset and other Parquet datasets, and potentially DuckDB for analytical workloads. Go services are deferred (see Section 6).

## System architecture

```mermaid
flowchart TB
    U[Users and External Developers]
    FE[TanStack Start Frontend - SSR on Cloudflare Workers]
    API[Public API Clients]
    CF[Cloudflare DNS / Edge]
    H[Hono API Gateway - Cloudflare Workers]

    AUTH[Authentication and API Keys]
    CACHE[Response Cache]
    ORCH[Request Validation and Orchestration]

    ING[Ingestion Jobs]
    ANALYTICS[Analytical Query Engine]

    PG[(PostgreSQL)]
    R2[(Cloudflare R2)]
    REDIS[(Redis / Valkey)]

    EXT[External Astronomy APIs]
    CAT[Catalog Sources and Releases]

    U --> CF
    U --> API

    API --> CF
    CF --> FE
    CF --> H
    FE -->|RPC| H

    H --> AUTH
    H --> CACHE
    H --> ORCH

    ORCH --> PG
    ORCH --> R2
    ORCH --> ANALYTICS
    ORCH -->|Throttled, on demand| EXT
    ORCH --> REDIS

    ING --> CAT
    ING --> EXT
    ING --> R2
    ING --> PG

    ANALYTICS --> R2
    ANALYTICS --> PG
```

This is a logical architecture, not a requirement that every component be deployed independently from day one.

# 4. Frontend Architecture

## Technology

- TanStack Start on Cloudflare Workers, for SSR and SEO
- React
- TypeScript
- Vite+
- TanStack Query
- A suitable component and visualization system for astronomical data exploration.

## Responsibilities

The frontend is primarily a presentation and interaction layer.

It should handle:

- Object search and exploration.
- Catalog browsing.
- Data visualization.
- Sky-region exploration.
- Pagination and infinite scrolling.
- User projects and saved queries.
- Query configuration and result presentation.
- API key management and usage information.

## Data fetching

TanStack Query should manage server state.

Recommended patterns:

- Centralized API client.
- Shared TypeScript response types.
- Query key factories.
- Cursor-based pagination.
- Infinite queries for large result collections.
- Query cancellation where appropriate.
- Cache invalidation after relevant mutations.

For large result sets, use virtualization to limit the number of rendered DOM elements.

Infinite queries and virtualization solve different problems:

- Infinite queries limit how much data is retrieved.
- Virtualization limits how much data is rendered.

Neither replaces efficient backend queries.

## Frontend/backend separation

The frontend should not:

- Connect directly to PostgreSQL.
- Connect directly to Redis.
- Query astronomical upstream databases.
- Implement catalog-specific identity resolution.
- Perform large-scale cross-matching.
- Contain substantial astronomical data-processing logic.

The frontend should consume stable, application-oriented API responses.

TanStack Start handles server rendering. Its server functions call Hono via RPC and relay the result to the page. They should not contain business logic, data access, or a separate backend.

# 5. Public API and BFF Architecture

## Technology

- Hono
- Cloudflare Workers
- TypeScript
- Cloudflare platform services where appropriate.

## Primary responsibility

Hono serves as the single public API entry point for the entire platform.

Both the TanStack Start application (through server functions and RPC) and external API consumers should use this same API.

This avoids maintaining separate backend implementations for frontend functionality and external developer access.

## API responsibilities

The Hono layer should own:

- HTTP routing.
- API key authentication.
- User authentication integration.
- Request validation.
- Rate limiting.
- API usage metering.
- Request normalization.
- Lightweight response transformations.
- Response aggregation.
- Cache lookup and population.
- Routing to internal services.
- Consistent error handling.
- Public API versioning.

Hono should stay a lightweight API boundary. While there is no Go service, expensive work belongs in database queries, precomputed indexes, and background jobs rather than in request handlers.

## Example API structure

```text
/api/v1/
    objects/
        search
        :identifier
        :identifier/aliases
        :identifier/measurements
        :identifier/catalogs
        :identifier/references

    catalogs/
        search
        :catalogId
        :catalogId/metadata

    sky/
        cone-search
        region-search

    queries/
        submit
        :queryId
        :queryId/results
        :queryId/status

    projects/
        ...

    account/
        ...

    api-keys/
        ...
```

The exact endpoint structure should evolve with the domain model.

## Example request flow

A user requests:

```http
GET /api/v1/objects/HD-12345
```

The request should follow this general flow:

1. Cloudflare receives the request.
2. Hono authenticates the user or API key.
3. Request parameters are validated and normalized.
4. Hono checks the appropriate cache.
5. On a cache miss, Hono resolves the identifier in PostgreSQL (`resolve_identifier`, which searches the alias index and the hosted SIMBAD identifiers). Only a name unknown to both goes to a throttled upstream lookup (Section 10, "Upstream service protection").
6. Hono retrieves the object's data from PostgreSQL or, for Gaia sources, from the tiles on R2 (see Section 7.2).
7. Hono returns a consistent public response.
8. Cacheable responses are cached according to their data version and freshness policy.

The public API should not expose internal service topology or upstream provider implementation details.

## API response design

Responses should use consistent envelopes where useful.

Example:

```json
{
  "data": {
    "id": "internal-object-id",
    "canonical_name": "Example Object",
    "coordinates": {
      "ra": 123.456,
      "dec": 45.678,
      "frame": "ICRS"
    },
    "identifiers": [],
    "measurements": [],
    "sources": []
  },
  "metadata": {
    "catalog_versions": {},
    "generated_at": "2026-11-10T00:00:00Z"
  }
}
```

Important response requirements:

- Preserve units.
- Explicitly identify coordinate reference frames.
- Include source provenance.
- Distinguish missing values from zero values.
- Preserve measurement uncertainty where available.
- Identify the source catalog and release.
- Avoid implying that measurements from different sources are directly interchangeable.

# 6. Backend Services

## Technology

The initial backend is TypeScript: Hono on Cloudflare Workers, with no separate Go service. Go is deferred until CPU intensity becomes a real bottleneck or Go would bring a drastic benefit.

Until then, expensive work belongs in database queries, precomputed indexes, and background jobs.

The rest of this section describes how Go would fit in if it is introduced.

## Go service responsibilities (if introduced)

Go would own workloads such as:

- Astronomical object identity resolution.
- Catalog cross-matching.
- Spatial query execution.
- Complex data retrieval.
- Large dataset processing.
- Data normalization where computationally significant.
- Background job execution.
- Specialized indexing and query algorithms.

Go is also suitable for ingestion workers and services that require substantial concurrency.

Python and astronomy-specific libraries such as Astropy and Astroquery should remain available for specialized ingestion and scientific transformations where they provide a clear advantage.

Avoid forcing every workload into one programming language.

## Internal service communication

Hono should communicate with Go through an internal HTTP API at first.

Use authenticated service-to-service communication.

Potential future alternatives include:

- gRPC for internal service communication.
- Dedicated job queues.
- Specialized processing services.

The Go service should not need to be publicly accessible to external API consumers.

## Latency considerations

The Worker-to-Go network hop introduces some latency, but the architectural benefits of centralized authentication, metering, caching, and API composition generally justify it.

Minimize unnecessary hops by:

- Keeping the Go service in a predictable deployment region.
- Reusing HTTP connections.
- Avoiding repeated serialization and deserialization.
- Returning only the data required by the caller.
- Using batch operations where appropriate.
- Measuring p50, p95, and p99 latency.

Cloudflare Smart Placement may be evaluated to improve Worker placement relative to backend dependencies.

# 7. Data Architecture

The system should use multiple storage technologies where each has a clearly defined responsibility.

Avoid treating PostgreSQL, DuckDB, R2, and Redis as interchangeable databases.

## 7.1 PostgreSQL

PostgreSQL should initially be the primary relational database.

Its responsibilities include:

- Canonical astronomical object records.
- Identifier and alias mappings.
- Catalog metadata.
- Cross-catalog relationships.
- Object classifications.
- Normalized measurements and metadata.
- Data provenance.
- Catalog release tracking.
- User accounts and projects.
- Saved queries and job metadata.

PostgreSQL should initially handle interactive metadata and identity-resolution queries.

It also holds the data hosted in full: the NASA Exoplanet Archive, a nearby-stars table for 3D proximity search, the alias index, SIMBAD's core tables (schema `simbad`), and popular small VizieR catalogs. The SIMBAD tables take roughly 20 to 25 GB with indexes, so a free tier is not enough.

PostgreSQL is not a lookup layer for R2 files. HEALPix is deterministic, so Workers compute tile locations themselves (see Section 7.2).

Evaluate PostGIS if spatial operations require it and the selected database provider supports the necessary extensions.

If PostGIS is unavailable or unsuitable, evaluate alternative spatial indexing approaches, including HEALPix-based partitioning and indexing.

Do not assume that every large astronomical catalog belongs in PostgreSQL.

## 7.2 Cloudflare R2

R2 should serve as the primary object-storage layer.

Store:

- The Gaia subset as HATS Parquet.
- Original downloads of catalogs hosted in full, where licensing permits.
- Versioned catalog snapshots.
- Compressed CSV and Parquet files.
- Raw ingestion artifacts for catalogs hosted in full.
- Large scientific data products.
- Query exports.
- Processed files and derived artifacts.

Where practical, use Parquet for analytical catalog storage.

Organize objects around source, catalog, release, and partition.

Example:

```text
/catalogs/
    gaia/
        dr3/
            metadata.json
            partitions/
                ...
    vizier/
        catalog-id/
            release/
                ...
/products/
    images/
    spectra/
/exports/
    ...
```

For catalogs hosted in full, the object store should preserve source files so that normalized tables and indexes can be rebuilt. Gaia source files are not kept. Each Gaia release records its upstream source, ingestion version, and checksums so the subset can be rebuilt from the upstream release.

R2 is not a replacement for a query engine.

### Gaia subset

The Gaia subset keeps every row and 33 columns, with the types Gaia publishes: `source_id`; position, parallax and proper motion, each with its error; the 10 correlation coefficients between those five parameters, without which positions can't be propagated to other epochs correctly; G, BP and RP magnitudes, each with its flux over error (Gaia publishes no magnitude errors, and the random error is 1.0857 divided by it); the radial velocity and its error, with `grvs_mag`, on which the DR3 correction for faint stars depends; RUWE; `astrometric_params_solved` (whether a parallax was measured at all); and `_healpix_29`, the position index rows are sorted by.

The file layout was settled by a prototype in November 2026: four DR3 tiles of contrasting density (sparse, Galactic plane, Galactic centre), read from a Worker against R2. Each tile has 25,000 rows per row group, with BYTE_STREAM_SPLIT encoding for floating-point columns, DELTA_BINARY_PACKED for `source_id` and `_healpix_29`, and Snappy compression. With the prototype's 27 columns that was about 101 bytes per source. The 6 columns added since (the three flux-over-errors, the radial velocity, its error and `grvs_mag`) bring it to about 114 bytes on random samples of tiles: about 205 GB for DR3 and, measured on DR4's own files, about 245 GB for its 2.0 billion sources in the same columns, of which the correlations are about 50 GB. DR4's build keeps 44 columns (about 270 GB) and adds an aligned companion of astrophysical parameters (about 170 GB); [GAIA_DR4.md](GAIA_DR4.md) has the plan. The radial velocity columns cost almost nothing, since only 34 million sources have one. Parquet's default encodings were about 40% larger.

What the prototype measured:

- Small cone searches and ID lookups read one row group (about 2.5 MB) and take 0.1 to 0.5 s once the tile's footer is cached. The first read of a footer by an isolate adds 0.5 to 1 s.
- A 30 arcmin cone in the Galactic plane (319,000 matches) read about 60 MB in 4 to 8 s and stayed within the Worker memory limit. Caps and pagination are needed for latency, not memory.
- Queries are mostly I/O. CPU was 5 to 40% of each query's time, most of it decompression and Parquet decoding.
- 10,000-row groups weren't faster for small queries and had footers 2.4 times larger. 50,000-row groups read twice as much per query.
- Snappy rather than ZSTD: ZSTD files are 10% smaller, but a Worker has to decompress them in pure JavaScript. That took about 40% of each query's CPU, against about 4% for Snappy, or roughly 50 ms more per query. The trade is about $0.27 a month of extra storage against about $1 per million queries in CPU, plus that 50 ms on every response. A ZSTD decoder compiled to WebAssembly at build time would reopen the choice.

Tiles use the HATS format, a HEALPix-partitioned Parquet layout with adaptive tile sizes. Adaptive tiles matter because the Galactic plane is far denser than the rest of the sky.

The read path in a Worker is:

1. Compute the covering tiles from the coordinates or `source_id`, using a small partition map stored in R2 and held in memory.
2. Range-read the Parquet footer and only the needed row groups. Do not stream whole files.
3. Filter to the exact query and return at most a capped number of rows.

Workers have a 128 MB memory limit per isolate, shared across concurrent requests, so row groups must stay small.

A Gaia `source_id` encodes its level-12 HEALPix index (`source_id / 2^35`). A source can sit outside the pixel its ID encodes, so ID lookups should also check neighboring tiles. Because rows are sorted by position, ID lookups select row groups by the `_healpix_29` range of that pixel, not by `source_id` statistics, which overlap between row groups. This reads one row group instead of a dozen.

## 7.3 DuckDB

DuckDB should be evaluated for analytical workloads, particularly large catalog queries against Parquet datasets.

Potential use cases:

- Bulk catalog analysis.
- Columnar filtering.
- Aggregations.
- Large dataset transformations.
- Cross-catalog analysis.
- Querying selected catalog partitions.

DuckDB can query Parquet directly, making it possible to retain large datasets in object storage rather than importing every record into PostgreSQL.

A dedicated DuckDB process or service may eventually be necessary for concurrent analytical workloads.

Do not assume DuckDB should become the primary transactional database.

Evaluate query performance, concurrency, remote object-storage access, and operational requirements before committing to it as a production service.

## 7.4 Redis / Valkey

Redis or Valkey should be an optional application cache.

Potential cached data:

- Resolved object identifiers.
- Frequently accessed object profiles.
- Popular catalog lookups.
- Common sky-region query results.
- Expensive reusable aggregations.
- Short-lived query and job state.

Cache keys should include relevant normalized parameters and catalog release/version information.

Example:

```text
object:resolved:{normalized_identifier}:{catalog_version}
object:profile:{object_id}:{catalog_version}
cone-search:{normalized_parameters}:{catalog_version}
```

Use request coalescing or equivalent mechanisms to avoid multiple simultaneous requests triggering the same expensive computation.

Do not use Redis as the authoritative store for astronomical catalog data.

## 7.5 Cloudflare caching

The Cloudflare Cache API is the first cache layer. It holds rolling public API responses with 7 to 30-day TTLs and stores no permanent data.

Workers KV is used for name-to-ID lookups. Arbitrary cone searches rarely repeat, so they do not justify KV's write costs.

Cache keys name the data release, such as `gaia-dr3`, because Gaia source IDs are not stable across releases.

Cloudflare's caching capabilities should complement any application-level caching added later.

Use edge caching for suitable HTTP responses, especially frequently requested public catalog data.

Consider:

- Cache-Control headers.
- Explicit cache TTLs.
- Version-aware cache keys.
- Purging or invalidation when appropriate.
- Different policies for public and authenticated data.

Do not assume edge cache is globally durable storage.

# 8. Astronomical Data Model

The data model is one of the most important parts of the platform.

The system should maintain a distinction between:

1. Astronomical objects.
2. Identifiers and aliases.
3. Catalog entries.
4. Measurements and properties.
5. Source records and provenance.
6. Relationships between catalog entries.

## 8.1 Canonical object

An internal canonical object represents the platform's best-known identity for an astronomical object.

It should have a stable internal identifier that does not depend on an external catalog identifier.

Conceptual schema:

```text
astronomical_objects
--------------------
id
canonical_name
object_type
right_ascension
declination
coordinate_frame
coordinate_epoch
created_at
updated_at
```

This record represents the platform's canonical entity, not necessarily a scientifically definitive identity.

Not every Gaia source gets a row. Rows are created for objects that are named, resolved, or matched, and the full Gaia catalog stays on R2.

Object identity can be uncertain or ambiguous. The model must support uncertainty and competing associations rather than forcing every external identifier into a single unquestionable match.

## 8.2 Identifiers and aliases

```text
object_identifiers
------------------
id
object_id
identifier
normalized_identifier
catalog_source
catalog_release
identifier_type
source_record_id
confidence
created_at
```

This table enables lookups by identifiers from SIMBAD, Gaia, VizieR, and other sources.

Important considerations:

- Identifier normalization.
- Case sensitivity.
- Whitespace and punctuation.
- Catalog-specific naming conventions.
- Ambiguous identifiers.
- Multiple objects associated with similar names.
- Historical identifiers and aliases.

Identifier resolution should be a first-class subsystem rather than a collection of string comparisons.

## 8.3 Catalogs and releases

```text
catalogs
--------
id
name
provider
description
catalog_type
metadata
created_at

catalog_releases
----------------
id
catalog_id
release_identifier
source_url
published_at
ingested_at
checksum
schema_version
status
```

Catalog release tracking is essential for reproducibility.

A query should be able to identify which catalog release produced its results.

## 8.4 Catalog records

```text
catalog_records
---------------
id
catalog_release_id
source_record_identifier
object_id
raw_record_reference
normalized_data
ingested_at
```

This is a conceptual model, not necessarily the final physical schema.

Large catalog records may need to live in columnar storage rather than individual PostgreSQL rows.

## 8.5 Measurements

```text
measurements
------------
id
object_id
catalog_release_id
measurement_type
value
unit
uncertainty
observation_time
source_record_id
metadata
```

Astronomical measurements must retain units, uncertainty, source information, and relevant observational context.

Avoid flattening scientifically distinct measurements into one generic value without preserving their meaning.

## 8.6 Provenance

Every imported or transformed record should be traceable to its source.

Track:

- Original source.
- Original catalog identifier.
- Catalog release.
- Ingestion timestamp.
- Transformation version.
- Relevant source record.
- Data quality or validation status.

This is important for both scientific correctness and debugging.

# 9. Object Resolution and Cross-Matching

Object resolution is a central platform capability.

The system should support multiple resolution strategies:

1. Exact normalized identifier lookup.
2. Alias lookup.
3. Catalog-specific identifier lookup.
4. Coordinate-based lookup.
5. Spatial proximity matching.
6. More advanced cross-matching using available attributes.

Do not assume that two records represent the same object simply because their identifiers are similar.

Coordinate-based matching should account for:

- Coordinate reference frames.
- Epoch differences.
- Proper motion.
- Positional uncertainty.
- Source-specific astrometric quality.
- Angular separation.
- Potentially multiple candidate matches.

For large-scale cross-matching, evaluate spatial partitioning and specialized algorithms rather than performing naive pairwise comparisons.

HEALPix is a potential foundation for partitioning astronomical objects by sky region.

The matching subsystem should retain:

- Candidate matches.
- Match confidence.
- Matching method.
- Matching parameters.
- Source records.
- Manual corrections where supported.

Identity resolution should be reproducible and auditable.

SIMBAD's identifiers are hosted (Section 10, "SIMBAD sync"), and `resolve_identifier` searches them alongside `object_identifiers`. Every SIMBAD object maps to an object through `object_catalog_records`. Existing objects are linked to the SIMBAD object that best shares their identifiers, and the rest get objects of their own. When SIMBAD merges two objects, or a SIMBAD-only object turns out to be one we already had, the SIMBAD-only object is merged: it keeps its id and `merged_into` points at the survivor. A name unknown locally is either not in SIMBAD or newer than the last sync; only then is SIMBAD asked (Section 10, "Upstream service protection").

# 10. Data Ingestion Architecture

The platform should own a repeatable ingestion pipeline for each hosted astronomical source.

What gets ingested depends on the data tier:

- **Hosted in full:** The NASA Exoplanet Archive, nearby stars, and popular small VizieR catalogs are downloaded and loaded into PostgreSQL. SIMBAD, which has no bulk download, is harvested into PostgreSQL over TAP (see "SIMBAD sync" below).
- **Hosted as a subset:** Gaia is processed one source file at a time, reduced to the chosen columns, and written to R2 as HATS Parquet. The source file is then discarded, so terabytes are never stored.
- **Fetched on demand:** Other Gaia columns, SIMBAD measurements and bibliography, and long-tail VizieR catalogs are not bulk-ingested.

`pnpm ingest gaia-tiles` builds the Gaia DR3 subset from the public HATS copy of DR3 on AWS Open Data. Only the subset's column chunks are downloaded, about 300 GB of the 765 GB source. Each tile is converted, read back and compared, uploaded, then discarded, and a build is published only once every tile is in place and it holds DR3's 1,811,709,771 sources. The HATS copy holds one of ESA's files three times (511,038 sources), so each tile keeps one row per `source_id` after checking the copies are identical. Its doubles were rounded in their last digits when it was imported, far below their uncertainties, and are kept as it holds them. DR4 follows once its bulk format is published. Keep each release in its own namespace, because the DR4 source list is independent of DR3.

## SIMBAD sync

`pnpm ingest simbad` hosts SIMBAD's `basic` (one row per object, with every error, quality and reference column), `ident`, `otypes`, `h_link` and `otypedef` tables in schema `simbad`, plus `merges`, a cumulative list of objects that vanished upstream and what they were merged into. The details are in `ingest/src/arcosmos_ingest/sources/simbad.py`.

- **Harvest.** oids are cut into 250,000-wide windows. Each table is counted per window in one `GROUP BY` query, and fetches are planned from those counts to stay under 1,000,000 rows (SIMBAD's limit is 2,000,000). Queries run one at a time as async TAP jobs, every fetch is checked against its windows' counts, and results are cached so an interrupted harvest resumes. A full harvest is a few hundred queries.
- **Deltas.** A release is named for SIMBAD's newest change date. After the first full harvest, each run fetches objects whose `update_date` is on or after the active release's date (about 5% of objects a month), then compares every window's count with SIMBAD's. A window that differs, from deletions, merges, or identifiers added without a new `update_date`, is fetched whole. The new release is the active one with those objects and windows replaced, built in new tables and published by swapping views. A delta that changes nothing is skipped. Run `--full` occasionally as a backstop for edits that change neither `update_date` nor any count.
- **Hosts.** CDS first, then the Harvard and IDIA mirrors; one host serves a whole run, and a host whose data is older than the active release is refused.
- **Provenance.** Raw query results are retained under `raw/simbad/<release>/`, each recorded with a URL that reruns its query, and every row records the release that fetched it.
- **License.** SIMBAD is ODbL 1.0. Attribution: cite Wenger et al. 2000 (A&AS 143, 9). Share-alike: a derived database we make public must be offered under the ODbL as well.

## Ingestion lifecycle

```mermaid
flowchart TD
    A[Scheduled or Manual Ingestion]
    B[Discover Source Release]
    C[Download Source Data]
    D[Store Raw Files in R2 Where Retained]
    E[Validate Checksums and Schema]
    F[Transform and Normalize]
    G[Load Catalog Data]
    H[Build or Update Indexes]
    I[Validate Imported Dataset]
    J[Publish New Catalog Version]

    A --> B --> C --> D --> E
    E --> F --> G --> H --> I --> J
```

## Ingestion requirements

Every ingestion process should be:

- Resumable.
- Idempotent.
- Version-aware.
- Observable.
- Validated.
- Capable of handling partial failures.

A failed import should not leave the active catalog in an inconsistent state.

Recommended release publishing process:

1. Discover a new catalog release.
2. Download the source data.
3. Store immutable source artifacts for catalogs hosted in full.
4. Validate file integrity.
5. Transform into the internal representation.
6. Load into staging tables or a new dataset version.
7. Build indexes.
8. Validate record counts and representative queries.
9. Publish the new version.
10. Retain the previous version according to retention policy.

Use atomic publication or version switching where possible.

Do not overwrite an active catalog while an import is incomplete.

## Upstream service protection

External services such as SIMBAD should not be queried indiscriminately.

Implement:

- Request throttling.
- Retry policies with backoff.
- Timeouts.
- Circuit breakers.
- Local caching.
- Request deduplication.
- Controlled synchronization schedules.

The platform should distinguish between locally available data and data that requires an upstream fallback.

A miss on a dataset that holds every row, such as the Gaia subset, means the record does not exist. Upstream fallback applies only to data not held locally.

On-demand fetches that cannot finish within a request go through a queue and return a job ID, because a queue cannot sit inside a synchronous request.

Customer traffic must not depend on a single upstream account, because one ban would take down the fallback for everyone.

For names not in the hosted SIMBAD tables, the request path (not built yet) should keep upstream load proportional to distinct unknown names, not traffic:

- One global token bucket for SIMBAD, in a Durable Object, of a few requests a second across all Workers.
- Concurrent misses for the same normalized name share one upstream call.
- "Not found" answers are cached per SIMBAD release, so repeated unknown names cost nothing until the next sync.
- A per-API-key quota of misses, so nobody can drain the shared budget with junk names.
- When the budget is spent, return a job ID instead of waiting.
- Fail over between CDS and its mirrors.

Respect upstream service terms, rate limits, and redistribution requirements.

# 11. Background Processing and Queues

Cloudflare Queues should be evaluated for asynchronous task coordination.

Potential jobs:

- Catalog synchronization.
- Source-data downloads.
- Ingestion workflows.
- Re-indexing.
- Cross-matching.
- Bulk exports.
- Large analytical queries.

A Worker can coordinate jobs and dispatch work to a dedicated processing environment, using TypeScript or Python batch jobs at first and Go only if it is introduced.

Worker memory and CPU limits rule out running bulk catalog loads inside a Worker, so ingestion needs compute outside Workers. Where it runs is an open decision (see Section 20).

The queue should not be assumed to perform the actual astronomical computation.

Long-running tasks should have:

- Unique job identifiers.
- Status tracking.
- Retry policies.
- Idempotency.
- Failure handling.
- Progress reporting where possible.
- Result storage.

Example job lifecycle:

```text
QUEUED
  -> RUNNING
  -> VALIDATING
  -> COMPLETED

Failure paths:
  -> RETRYING
  -> FAILED
  -> CANCELLED
```

Large user queries should generally use an asynchronous job model rather than holding an HTTP connection open indefinitely.

# 12. Cloudflare Infrastructure

Cloudflare should provide the public-facing infrastructure and lightweight application services.

## Cloudflare Workers

Primary runtime for the TanStack Start frontend and the Hono API.

Responsibilities:

- Public HTTP API.
- Request routing.
- Authentication integration.
- API key enforcement.
- Rate limiting.
- Lightweight orchestration.
- Edge caching.

## Cloudflare R2

Primary object-storage destination for the Gaia subset, other Parquet datasets, retained raw files, and scientific files.

## Cloudflare Queues

Optional asynchronous job coordination and ingestion scheduling.

## Cloudflare Cache

The first cache layer, holding rolling public API responses.

## Cloudflare KV

Name-to-ID lookups.

## Cloudflare Hyperdrive

The expected path for PostgreSQL connectivity, since Hono talks to the database directly while there is no Go service.

Evaluate compatibility with the selected PostgreSQL provider and connection requirements.

## Cloudflare Durable Objects

Potential future use cases:

- Per-catalog ingestion coordination.
- Preventing duplicate expensive work.
- Stateful job coordination.
- Per-resource coordination.

Not intended as the primary astronomical data store.

## Cloudflare D1

Not recommended as the primary catalog database.

It may be useful for small auxiliary application data, but PostgreSQL is the preferred initial relational database for the core platform.

# 13. Database and Storage Strategy

The system should begin with a relatively small number of components.

Recommended initial architecture:

| Layer | Initial technology | Responsibility |
|---|---|---|
| Frontend | TanStack Start / React / TypeScript on Workers | Server rendering and user interface |
| API layer | Hono / Workers | Public API and domain logic |
| Heavy compute | Database and background jobs (Go deferred) | Expensive processing |
| Relational database | PostgreSQL | Aliases, SIMBAD, small hosted catalogs, nearby stars, metadata |
| Object storage | Cloudflare R2 | Gaia subset, retained raw files, other Parquet |
| Analytical engine | DuckDB | Selected analytical workloads |
| Cache | Cloudflare Cache API, KV for names | Rolling public responses and name-to-ID lookups |
| Queue | Cloudflare Queues or equivalent | Background processing |

The architecture should allow the analytical engine and additional cache layers to be introduced incrementally.

The estimated base cost is roughly $6 to $10 a month: R2 storage for the Gaia subset, the $5 Workers base plan, KV, and PostgreSQL on a free tier. That excludes one-off ingestion compute and PostgreSQL beyond a free tier, which hosting SIMBAD requires: roughly 20 to 25 GB, and room for a second copy while a new release is built.

Do not introduce infrastructure merely because it appears in the proposed architecture.

# 14. API Security and Access Control

Because the API is intended to support external developers, API security should be designed from the beginning.

Requirements:

- API key generation and revocation.
- Secure API key storage.
- Key hashing rather than storing plaintext secrets.
- Authentication middleware.
- Per-key rate limits.
- Usage metering.
- Request logging.
- Abuse prevention.
- Appropriate CORS policies.
- Separate public and internal endpoints.
- Authenticated internal service communication.

API keys should have identifiable owners and configurable permissions or quotas where appropriate.

Sensitive user information and private projects must never be exposed through shared response caches.

If a Go backend is introduced, it should validate internal service authentication rather than trusting any request simply because it originated from a Worker.

# 15. Reliability and Observability

The platform should provide sufficient observability to identify slow queries, ingestion failures, upstream instability, and storage issues.

Track at minimum:

## API metrics

- Request count.
- Error rate.
- Latency percentiles.
- Endpoint-level latency.
- Cache hit rate.
- Authentication failures.
- API usage by key.

## Backend metrics

- Hono domain-logic latency.
- Database query latency.
- Connection utilization.
- Memory and CPU.
- Queue depth.
- Job duration.
- Job failure rate.

## Data quality metrics

- Records imported.
- Records rejected.
- Missing or invalid identifiers.
- Duplicate identifiers.
- Catalog version.
- Ingestion duration.
- Validation failures.
- Cross-match statistics.

## Logging

Use structured logs with correlation/request IDs across:

```text
Client
  -> TanStack Start (Cloudflare Worker)
  -> Hono (Cloudflare Worker)
  -> Database
```

This is particularly important for understanding the latency cost of the BFF architecture.

## Backup and recovery

Define backup policies for PostgreSQL and immutable retention policies for important source data in R2.

Test restoration, not just backup creation.

Catalogs hosted in full should be reproducible from retained source files wherever licensing and retention terms permit. The Gaia subset should be reproducible from the upstream release, ingestion version, and recorded checksums.

# 16. Deployment Architecture

A practical deployment strategy:

## Frontend

Deploy the TanStack Start application to Cloudflare Workers with server-side rendering.

## Hono API

Deploy Hono to Cloudflare Workers.

Use environment-specific configuration and secrets.

## Go services (if introduced)

Deploy Go services to a suitable container or compute platform.

Possible environments include:

- AWS ECS/Fargate.
- AWS EC2.
- Cloudflare Workers for suitable Go/WASM workloads, if appropriate.
- Other container hosting providers.

A conventional Go container is the simpler default for computationally intensive workloads.

## PostgreSQL

Use a managed PostgreSQL provider initially.

Choose based on:

- Required extensions.
- Storage capacity.
- Query performance.
- Connection limits.
- Backup and recovery.
- Availability.
- Geographic placement.

Do not select a provider solely on its entry-level pricing.

## Infrastructure configuration

Keep infrastructure configuration version-controlled.

Use separate development, staging, and production environments.

Keep credentials and secrets out of source control.

# 17. Performance Strategy

The system should optimize for common astronomical query patterns.

Important query categories:

### Object lookup

Resolve an identifier and retrieve an object's normalized profile.

Expected to be a highly optimized, frequently cached operation.

### Alias resolution

Resolve common and catalog-specific identifiers to canonical objects.

Requires efficient identifier indexing.

### Cone search

Retrieve objects within a specified angular radius.

Served from the Gaia HATS tiles on R2 (see Section 7.2). A 5° cone averages about 3.4 million Gaia rows and far more in the Galactic plane, so responses are capped, and larger results are paginated by tile or run as jobs.

### 3D proximity search

Retrieve objects within a physical distance of a target.

A sphere around a nearby star spans the whole sky, so HEALPix tiles would require a full scan. Serve these from the nearby-stars table in PostgreSQL. Distant targets can use a cone plus a parallax filter.

### Catalog filtering

Filter a catalog by coordinates, measurements, classification, or other attributes.

May be handled by PostgreSQL for smaller interactive workloads or an analytical engine for larger workloads.

### Cross-catalog queries

Combine information from multiple catalog releases.

Requires efficient identity relationships and careful provenance handling.

### Bulk analysis

Potentially millions of records or large exports.

Should use asynchronous processing and analytical infrastructure rather than standard interactive API request handling.

## Pagination

Prefer cursor-based/keyset pagination for large result sets.

Avoid large OFFSET-based pagination.

A cursor should contain enough information to resume a stable ordered query.

## Caching

Cache frequently accessed, repeatable results.

Include catalog versions in cache keys so new releases do not accidentally serve stale data.

Do not depend on caching to compensate for fundamentally inefficient database queries.

# 18. Initial Implementation Roadmap

The architecture should be built incrementally.

## Phase 1: Core foundation

Implement:

- TanStack Start application on Cloudflare Workers.
- Hono public API.
- PostgreSQL database.
- R2 object storage.
- Basic object and identifier schema.
- NASA Exoplanet Archive ingestion.
- Gaia DR3 subset on R2.
- Cloudflare Cache API for public responses.
- Basic identifier resolution.
- Standardized API response format.

Goal: Search for an astronomical object and return consolidated information from multiple sources.

## Phase 2: Catalog expansion

Implement:

- Gaia DR4 subset, once its bulk format is published.
- Nearby-stars table.
- Popular small VizieR catalogs.
- Catalog release management.
- More complete alias resolution.
- Source provenance.
- Improved object profiles.
- Coordinate-based lookup.
- Cone search over Gaia tiles.

Goal: Provide a meaningful unified astronomical object experience.

## Phase 3: Processing and analytical workloads

Introduce:

- Go processing services, only if CPU intensity has become a real bottleneck.
- Dedicated ingestion workers.
- Cross-matching algorithms.
- Spatial indexing improvements.
- DuckDB or another analytical engine where justified.
- Asynchronous query jobs.

Goal: Support more advanced queries without compromising interactive performance.

## Phase 4: Production API infrastructure

Implement:

- API key authentication.
- Usage metering.
- Rate limits.
- Public API documentation.
- Request-level observability.
- Cache infrastructure.
- Improved availability and recovery.

Goal: Support external developers reliably.

## Phase 5: Scale and optimization

Based on actual workload measurements:

- Partition large datasets.
- Optimize PostgreSQL indexes.
- Introduce database replicas where justified.
- Scale analytical compute independently.
- Expand cache capacity.
- Optimize catalog ingestion.
- Evaluate specialized spatial indexing.
- Introduce additional services only when necessary.

# 19. Important Architectural Constraints

The following should remain explicit constraints throughout development:

1. The frontend must not be coupled to individual upstream astronomy providers.
2. The public API must remain independent of internal service implementation.
3. Hono request handlers should not perform heavy computation. It belongs in the database or background jobs.
4. Internal services, including Go if introduced, should not need to expose their endpoints publicly.
5. Raw source data for catalogs hosted in full should be retained independently of normalized database representations where permitted. Gaia source files are not retained, so the subset must stay rebuildable from the upstream release.
6. Catalog release versions must be tracked.
7. Identity resolution must account for ambiguous matches.
8. Measurements must retain units, uncertainty, and provenance.
9. Large analytical workloads must not block ordinary API requests.
10. Caching must not be required for correctness.
11. Ingestion must be resumable and safe to repeat.
12. External catalog licensing and redistribution conditions must be respected.
13. Gaia reads in Workers must stay within the 128 MB isolate memory limit.
14. Customer traffic must not depend on a single upstream account.

# 20. Open Technical Decisions

These decisions require additional research and benchmarking before becoming permanent architectural commitments.

| Decision | Options to evaluate |
|---|---|
| PostgreSQL provider | PlanetScale Postgres, Neon, AWS RDS, other managed PostgreSQL |
| PostgreSQL spatial indexing | PostGIS, HEALPix-based indexing, specialized spatial indexes |
| Analytical engine | DuckDB, ClickHouse, PostgreSQL, hybrid approach |
| Cache beyond the Cache API | KV scope, Redis, Valkey, combination |
| Go deployment (if introduced) | ECS/Fargate, EC2, other container infrastructure |
| Ingestion language | TypeScript, Python/AstroPy, combination |
| Ingestion compute | Container or batch compute outside Workers |
| Which VizieR catalogs to host | Host fully, or query upstream on demand, per catalog |
| Upstream access terms | Gaia limits for authenticated accounts, to confirm with ESA. SIMBAD is ODbL 1.0; ask CDS about a bulk dump or mirror feed |
| SIMBAD share-alike | How to offer SIMBAD-derived data (including the alias index) under the ODbL, likely periodic dumps |
| Job coordination | Cloudflare Queues, other queue system |
| Partitioning outside the Gaia subset | HATS, spatial partitions, source-native partitions |
| Object resolution | Exact alias matching, coordinate matching, probabilistic matching |
| Database organization | Shared catalog tables, per-catalog tables, hybrid |

These decisions should be based on representative catalog imports and realistic query benchmarks.

---

# 21. Final Recommended Starting Architecture

The recommended initial architecture is deliberately simple:

```text
TanStack Start (SSR on Cloudflare Workers)
       |
       | RPC
       v
Cloudflare Workers
    Hono API
    Resolution and Spatial Queries
       |
       +------ Cloudflare Cache API
       |       Rolling Public Responses
       |       (KV for Name-to-ID Lookups)
       |
       +------ PostgreSQL
       |       Aliases
       |       SIMBAD (objects, identifiers, types, hierarchy)
       |       Exoplanet Archive
       |       Nearby Stars
       |       Popular Small VizieR Catalogs
       |       Metadata and Provenance
       |
       +------ Cloudflare R2
       |       Gaia Subset (HATS Parquet)
       |       Retained Raw Files
       |
       +------ Upstream Archives (on demand, throttled)
               Other Gaia Columns
               SIMBAD Measurements and Bibliography
               Names Newer Than the Last SIMBAD Sync
               Long-Tail VizieR Catalogs

Background:
    Ingestion Jobs
    Cloudflare Queues
    TypeScript / Python Processing

Future:
    Go Services, once CPU intensity justifies them
    DuckDB / Analytical Engine
    Redis / Valkey
    Advanced Spatial Indexing
```

The most important initial deliverable is not a sophisticated distributed data platform.

It is a reliable pipeline that takes data from multiple astronomical sources, normalizes it into a consistent internal model, resolves object identities, and exposes the result through a clean public API.

The infrastructure should grow around that capability rather than precede it.
