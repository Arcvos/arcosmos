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
pnpm ingest simbad         # SIMBAD: full the first time, then what changed -> simbad.*
pnpm ingest jmdc           # JMDC, measured star diameters (VizieR II/345) -> jmdc.diameters
pnpm ingest identity       # canonical objects and identifiers from the above
pnpm ingest resolve "Proxima Centauri b"
pnpm ingest status         # releases and recent runs
pnpm ingest client-key arcosmos-web   # API key of a first-party client (see below)
pnpm ingest plan ada@example.org starter   # move an account to a plan (see below)
```

## Production

`pnpm ingest:prod <command>` runs any command against production's database instead of
the local one:

```sh
pnpm ingest:prod status
pnpm ingest:prod jmdc && pnpm ingest:prod identity
```

- Production's connection string lives in `ingest/.env.production` (gitignored). Copy
  `.env.production.example` to it once and fill in `DATABASE_URL`, as the admin role
  migrations run as.
- That file alone sets production's database. A `DATABASE_URL` in the shell doesn't
  override it, and without the file the command stops instead of using the local database.
- Everything else, such as R2, comes from `ingest/.env` unless the production file sets it.
- Every production command starts by naming the database host on stderr.
- `pnpm ingest <command>` never reads the production file.

## Plans

Until billing exists, paid plans (`db/migrations/0013`) are assigned by hand.

```sh
pnpm ingest plan ada@example.org           # show the account's plan and this month's usage
pnpm ingest plan ada@example.org starter   # move it to Starter
pnpm ingest plan 0b5e6c1e-… pilot          # or name the account by its id
```

- The account is named by its id, or by the email address of the person whose personal
  account it is.
- An unknown plan lists the plans there are: `free`, `starter`, `pilot`, `pro`, `team`.
- The API reads the plan with the key on every request, so a move applies to the account's
  next request.
- `pnpm ingest plan` changes the local database. Use `pnpm ingest:prod plan` for production.

## First-party client keys

Every API route needs a key. Arcosmos's own apps call the API with keys of their own,
marked by `api_keys.client` (`db/migrations/0010`). Such a key may name the visitor each
request is for, so every visitor gets their own rate limit. Until accounts exist, it is
also the only kind of key that may create keys.

```sh
pnpm ingest client-key arcosmos-web
```

- The command creates the client's key, or rotates it. Rotating revokes the previous key at
  once, so put the new one in place straight away.
- It prints the key on stdout, once, and what it did on stderr. Arcosmos keeps only the key's
  SHA-256, so a lost key can't be recovered, only rotated.
- Keys are made exactly as the API makes them (`api/src/v1/keys.ts`).
- The website reads its key as the secret `ARCOSMOS_API_KEY`:
  - locally, put `ARCOSMOS_API_KEY=arc_…` in `frontend/.dev.vars`;
  - when deployed, run `wrangler secret put ARCOSMOS_API_KEY` in `frontend/`.
- `pnpm ingest client-key` makes a local key. Production's key comes from
  `pnpm ingest:prod client-key arcosmos-web`, which revokes the site's live key at once.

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

With SIMBAD loaded, `resolve_identifier` also searches SIMBAD's identifiers, and identity
sync gives every SIMBAD object an object (linked to an existing one where they share
identifiers). Objects that turn out to be the same are merged: the merged one keeps its
id, and `merged_into` names the one that remains. The first sync after a full SIMBAD
harvest creates about 22 million objects, so expect it to take a while.

The normalizer's tests need a database with the migrations applied (use a scratch one):

```sh
TEST_DATABASE_URL=postgresql://... uv run pytest
```

CDS catalogs (CNS5, GCNS, JMDC) keep the CDS labels as column names, so they match their
VizieR documentation exactly. Mixed-case labels need quotes in SQL (`select "Plx" from
gcns.selected`). If CDS's main archive is down, the files come from the NAOJ mirror.

JMDC has one row per published measurement and no row id, so a JMDC record is a star:
its `ID1` and every row with it. Identity sync links each star to the one object with an
identifier that normalizes like its `ID1`, or else like the name a publication used
(`ID2`), and leaves it unlinked when no object, or several, match. JMDC creates no objects.
Run `pnpm ingest identity` after loading it.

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

## SIMBAD

SIMBAD has no bulk download, so `pnpm ingest simbad` harvests its TAP service: the
first run takes everything (about 22 million objects and 70 million identifiers, a few
hundred queries run one at a time), and later runs take only what changed since the
active release. A release is named for SIMBAD's newest change date, e.g. `2026-10-14`.
How deltas stay correct, and what each table holds, is documented in
[simbad.py](src/arcosmos_ingest/sources/simbad.py).

```sh
pnpm ingest simbad                  # full the first time, a delta after that
pnpm ingest simbad --full           # everything again (a backstop; run now and then)
pnpm ingest simbad --host harvard   # pick the TAP service: cds, harvard or idia
pnpm ingest simbad --sample 3377000-3382000 --sample 1574000-1577000
                                    # development: only these oid ranges (*.sample release)
```

Without `--host`, CDS is tried first, then the Harvard and IDIA mirrors. An interrupted
harvest resumes from its downloads under `data/downloads/simbad/` (`--refresh` discards
them). The tables take roughly 20 to 25 GB with indexes, and building a release needs
room for a second copy; the superseded release's tables are dropped once a new one is
active. Computing the lookup key for every identifier takes up to an hour on the first
load (about 44 µs each, parallelized where PostgreSQL can). Later releases only key new
identifiers.

Tables, in schema `simbad`: `basic`, `ident` (with `normalized` and `namespace`),
`otypes`, `h_link`, `otypedef` and `merges` (objects that vanished upstream and their
successors). SIMBAD's column names, units and descriptions are kept as published.

SIMBAD is published under the ODbL 1.0. Credit it as `catalogs.citation` says, and note
that a database derived from it that we make public must be offered under the ODbL too.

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
