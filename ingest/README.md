# arcosmos-ingest

Batch jobs that download catalogs and load them into Arcosmos storage. They run outside
Workers (see "Data model and ingestion" in [AGENTS.md](../AGENTS.md)).

## Setup

1. Install [uv](https://docs.astral.sh/uv/). It installs the right Python on first run.
2. Copy `.env.example` to `.env` and fill in `DATABASE_URL`. Add the R2 credentials to
   retain raw files in R2. Without them, raw files are kept under `data/raw/`.
3. From the repo root:

```sh
pnpm ingest migrate   # apply db/migrations
pnpm ingest nea       # snapshot the NASA Exoplanet Archive
pnpm ingest status    # releases and recent runs
```

## How a load works

Each job downloads to `data/downloads/<catalog>/<release>/` and records a sha256 for
every file. It retains a gzipped copy of each raw file in R2 under
`raw/<catalog>/<release>/`, then loads the data into new tables named for the release,
such as `nea.ps_r20261111`, and validates them. Only after all of that succeeds does
it point the public views (`nea.ps`) at the new tables and mark the release active,
in a single transaction. A failed or interrupted load never touches the active
release. Rerunning resumes from the cached download, and a snapshot identical to the
active release is skipped.

Every row carries `source_row`, its line in the retained raw file, and the views add
`catalog_release_id`. Column units and descriptions are recorded per release in
`catalog_columns`.
