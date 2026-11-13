# arcosmos-ingest

Batch jobs that download catalogs and load them into Arcosmos storage. They run outside
Workers (see "Data model and ingestion" in [AGENTS.md](../AGENTS.md)).

## Setup

1. Install [uv](https://docs.astral.sh/uv/). It installs the right Python on first run.
2. Copy `.env.example` to `.env` and fill in `DATABASE_URL`. Add the R2 credentials to
   retain raw files in R2. Without them, raw files are kept under `data/raw/`.
3. From the repo root:

```sh
pnpm ingest migrate        # apply db/migrations
pnpm ingest nea            # snapshot the NASA Exoplanet Archive        -> nea.ps, nea.pscomppars, nea.stellarhosts
pnpm ingest cns5           # CNS5, all known objects within 25 pc        -> cns5.stars
pnpm ingest gcns           # GCNS, Gaia objects within about 100 pc      -> gcns.selected
pnpm ingest nearby-stars   # 3D table built from the active CNS5 + GCNS -> nearby.stars
pnpm ingest identity       # canonical objects and identifiers from the above
pnpm ingest resolve "Proxima Centauri b"
pnpm ingest status         # releases and recent runs
```

## Object identity

`pnpm ingest identity` maintains `astronomical_objects` (permanent UUIDs),
`object_catalog_records` (which catalog records describe each object),
`object_identifiers` (aliases with confidence and provenance) and `object_relations`
(planet orbits host). It runs in one transaction, can be repeated, and never deletes
or re-keys an object, so object IDs survive new catalog releases and Gaia DR4. Run it
after loading or refreshing a catalog. How records are matched is documented in
[identity.py](src/arcosmos_ingest/identity.py).

Names are compared through the SQL function `normalize_identifier`, so the ingest code
and the API share one implementation. `resolve_identifier(name)` returns every
candidate object, best first:

```sql
select * from resolve_identifier('Proxima Centauri b');
```

The normalizer's tests need a database with the migrations applied (use a scratch one):

```sh
TEST_DATABASE_URL=postgresql://... uv run pytest
```

CDS catalogs (CNS5, GCNS) keep the CDS labels as column names, so they match their
VizieR documentation exactly. Mixed-case labels need quotes in SQL (`select "Plx" from
gcns.selected`). If CDS's main archive is down, the files come from the NAOJ mirror.

`nearby.stars` has clean column names, positions in parsecs (`x_pc`, `y_pc`, `z_pc`,
ICRS-aligned, Sun at the origin) and a GiST-indexed `position` cube. Stars within 10
light-years (3.066 pc) of Proxima Centauri:

```sql
with t as (select position, x_pc, y_pc, z_pc from nearby.stars where gj = '551'),
     r as (select 10 / 3.26156 as pc)
select s.gj, s.component, s.gaia_dr3_source_id, s.position <-> t.position as pc_away
from nearby.stars s, t, r
where s.position <@ cube(array[t.x_pc - r.pc, t.y_pc - r.pc, t.z_pc - r.pc],
                         array[t.x_pc + r.pc, t.y_pc + r.pc, t.z_pc + r.pc])
  and s.position <-> t.position <= r.pc
order by pc_away;
```

How rows are selected and deduplicated is documented in
[nearby_stars.py](src/arcosmos_ingest/sources/nearby_stars.py). Each build records its
input releases and its selection counts in `catalog_releases.metadata`.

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
