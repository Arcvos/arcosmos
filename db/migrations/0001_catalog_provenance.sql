-- Catalog provenance: which catalogs we hold, which releases of them, the raw files
-- each release came from, and the upstream column metadata (units, descriptions).
--
-- Identity tables (astronomical_objects, object_identifiers) arrive in a later
-- migration, designed against the alias data they will hold.

create table catalogs (
    id             text primary key,                -- stable slug, e.g. 'nasa-exoplanet-archive'
    name           text not null,
    provider       text not null,
    description    text,
    homepage_url   text,
    hosting_tier   text not null check (hosting_tier in ('hosted', 'subset', 'on_demand')),
    license        text,
    citation       text,                            -- acknowledgement text the provider asks for
    created_at     timestamptz not null default now(),
    updated_at     timestamptz not null default now()
);

create table catalog_releases (
    id                     bigint generated always as identity primary key,
    catalog_id             text not null references catalogs (id),
    -- Upstream release name ('gaia-dr3'), or the retrieval date for catalogs
    -- that update continuously and have no numbered releases.
    release_identifier     text not null,
    status                 text not null default 'loading'
                           check (status in ('loading', 'active', 'superseded', 'failed')),
    source_url             text,
    retrieved_at           timestamptz,
    upstream_published_at  timestamptz,
    -- sha256 over the sorted "name sha256" lines of the release's raw files, so an
    -- unchanged upstream snapshot is recognised and not loaded twice.
    content_sha256         text,
    schema_version         integer not null,         -- version of our physical layout for this catalog
    ingest_version         text not null,            -- ingest package version and git commit
    row_counts             jsonb not null default '{}',
    metadata               jsonb not null default '{}',
    created_at             timestamptz not null default now(),
    activated_at           timestamptz,
    unique (catalog_id, release_identifier)
);

-- At most one release per catalog serves queries at a time.
create unique index catalog_releases_one_active
    on catalog_releases (catalog_id)
    where status = 'active';

create table catalog_release_files (
    catalog_release_id  bigint not null references catalog_releases (id) on delete cascade,
    name                text not null,               -- logical file name, e.g. 'ps.csv'
    -- Where the retained copy lives (r2://bucket/key). Null when the file is not
    -- retained, as with Gaia source files.
    storage_uri         text,
    source_url          text not null,
    sha256              text not null,               -- of the bytes exactly as downloaded
    bytes               bigint not null,
    stored_bytes        bigint,                      -- size of the retained (compressed) copy
    row_count           bigint,
    retrieved_at        timestamptz not null,
    primary key (catalog_release_id, name)
);

-- Upstream column metadata, captured per release because units and meanings can
-- change between releases.
create table catalog_columns (
    catalog_release_id  bigint not null references catalog_releases (id) on delete cascade,
    table_name          text not null,               -- upstream table name
    column_name         text not null,
    ordinal             integer not null,            -- position in the loaded table
    upstream_datatype   text,
    pg_type             text not null,
    unit                text,                        -- as published upstream, not normalized
    ucd                 text,                        -- IVOA Unified Content Descriptor
    description         text,
    -- False when the upstream returns the column but leaves it out of its published
    -- schema, so unit and description may be missing.
    documented          boolean not null,
    primary key (catalog_release_id, table_name, column_name)
);

create table ingestion_runs (
    id                  bigint generated always as identity primary key,
    catalog_id          text not null references catalogs (id),
    catalog_release_id  bigint references catalog_releases (id) on delete set null,
    ingest_version      text not null,
    status              text not null default 'running'
                        check (status in ('running', 'succeeded', 'skipped', 'failed')),
    started_at          timestamptz not null default now(),
    finished_at         timestamptz,
    error               text,
    details             jsonb not null default '{}'
);

create index ingestion_runs_catalog_started on ingestion_runs (catalog_id, started_at desc);
