# arcosmos-ingest

Batch jobs that download catalogs and load them into Arcosmos storage. They run outside
Workers (see "Data model and ingestion" in [AGENTS.md](../AGENTS.md)).

## Setup

1. Install [uv](https://docs.astral.sh/uv/). It installs the right Python on first run.
2. Copy `.env.example` to `.env` and fill in `DATABASE_URL`. Add the R2 credentials to
   retain raw files in R2. Without them, raw files are kept under `data/raw/`.
3. From the repo root:

```sh
pnpm ingest migrate        # apply db/migrations (db/before holds what an empty database needs first)
pnpm ingest nea            # snapshot the NASA Exoplanet Archive        -> nea.ps, nea.pscomppars, nea.stellarhosts
pnpm ingest cns5           # CNS5, all known objects within 25 pc        -> cns5.stars
pnpm ingest gcns           # GCNS, Gaia objects within about 100 pc      -> gcns.selected
pnpm ingest nearby-stars   # 3D table built from the active CNS5 + GCNS -> nearby.stars
pnpm ingest simbad         # SIMBAD: full the first time, then what changed -> simbad.*
pnpm ingest jmdc           # JMDC, measured star diameters (VizieR II/345) -> jmdc.diameters
pnpm ingest jsdc           # JSDC, estimated star diameters (VizieR II/346) -> jsdc.stars
pnpm ingest literature     # the hand-made compilation, curated/literature.toml -> literature.*
pnpm ingest names          # the curated names, curated/names.toml       -> names.entries
pnpm ingest hipparcos      # Hipparcos, the new reduction (VizieR I/311)   -> hipparcos.stars
pnpm ingest solar-system   # the Sun's planets, curated/solar_system.toml -> solar_system.*
pnpm ingest identity       # canonical objects and identifiers from the above
pnpm ingest gaia-tiles --build v3   # Gaia DR3 subset (see below)    -> R2 catalogs/gaia/dr3/v3
pnpm ingest gaia-release --build v2 # register a published build as the gaia-dr3 catalog
pnpm ingest gaia-dr4-tiles --build v1 --stage G:/arcosmos-gaia/dr4-stage
                                    # Gaia DR4 core + companion (see below) -> R2 catalogs/gaia/dr4{,-ap}/v1
pnpm ingest gaia-dr4-links --build v1   # DR3 sources DR4 renumbered    -> R2 catalogs/gaia/dr4-links/v1
pnpm ingest gaia-release --release dr4 --build v1 --links v1   # register them as the gaia-dr4 catalog
pnpm ingest gaia-dr4-candidates    # DR4's exoplanet candidates and their solutions -> gaia_dr4_candidates.*
pnpm ingest resolve "Proxima Centauri b"
pnpm ingest status         # releases and recent runs
pnpm ingest client-key arcosmos-web   # API key of a first-party client (see below)
pnpm ingest plan ada@example.org starter   # move an account to a plan (see below)
pnpm ingest instructor ada@example.org     # approve a professor for the dashboard (see below)
pnpm ingest restore-check  # whether a restored copy of the database is whole (AGENTS.md, Restoring the database)
pnpm ingest growth         # sign-ups, first calls, weekly use, where people came from (see below)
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
- `DATABASE_WORK_MEM` (such as `128MB`) is the `work_mem` each ingest connection sets for
  itself, so large sorts and hash joins stay in memory. Like `DATABASE_URL`, production's
  comes from the production file alone. Unset, the server's default applies. It caps each
  sort or hash in each process, not a query, so keep it well under the server's memory.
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

## Instructors

The professors' dashboard (`/classroom` on the site) gives the labs' answer keys, so each
account is approved by hand (`db/migrations/0026`), once you know who it belongs to.

```sh
pnpm ingest instructor                      # who is approved
pnpm ingest instructor ada@example.org --name "Professor Lovelace" --school "Example University"
pnpm ingest instructor ada@example.org --revoke
```

- They must have signed in on the site once, which makes their account.
- `--name` is what students see beside the class. Without it, they see the account's name.
- Revoking keeps their classes and answers, which come back if they're approved again.
- For production, use `pnpm ingest:prod instructor`.

## Growth report

Whether people sign up, call the API and come back, as totals and by week, and how they say
they found Arcosmos.

```sh
pnpm ingest:prod growth               # production, the last 8 weeks
pnpm ingest:prod growth --weeks 26
pnpm ingest:prod growth --everyone    # our own accounts too
```

- It only reads, in a transaction the server refuses any write in, and prints what each figure
  counts under the figures.
- `OWN_ACCOUNTS` in `ingest/.env.production` names our own accounts, which it leaves out: the
  email addresses they sign in with, or account ids, separated by commas. An entry that names
  no account is warned about by its place in the list.
- It prints no names, addresses or account ids. What someone typed after "Somewhere else" is
  printed as they wrote it.
- A table whose migration hasn't been applied (billing's 0028, the question's 0030) leaves its
  line saying so. The rest is printed.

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

**After an edit to a curated file it's fast.** Such an edit can touch only the objects with an
identifier of our own, about 17,000 of 22 million, so only those are worked out again.

- **It decides by itself,** and logs which it is and why. A sync is full when, since the last
  one, any of these changed: a release of SIMBAD, the Exoplanet Archive, JSDC, Hipparcos or the
  nearby-star catalogs; `identity.py` or `sky_index.py`; any SQL function in the public schema.
  It is also full when the last sync stopped partway.
- **`pnpm ingest identity --full`** runs a full one whatever changed.
- **A migration that changes the synced rows themselves,** other than through a function, isn't
  noticed. End it with this, so the next sync is a full one:

  ```sql
  update ingestion_runs set details = details - 'state' where job = 'identity_sync';
  ```

- **The API is never kept waiting.** The nearby-star, name-search and fast-mover tables are
  worked out apart, then only their changed rows are written (`db/migrations/0032`). Don't go
  back to `truncate`, which shuts readers out until the commit.
- `tests/test_identity_sync.py` holds a fast sync to a full one's result, on the fixture
  database. A new step in the sync, or a new input, needs a case there.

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

The normalizer's tests need a database with the migrations applied. The fixture database
serves (`pnpm ingest fixture-load`; AGENTS.md, The fixture database), as in CI:

```sh
TEST_DATABASE_URL=postgresql://... uv run pytest
```

CDS catalogs (CNS5, GCNS, JMDC, JSDC, Hipparcos) keep the CDS labels as column names, so they
match their VizieR documentation exactly. Mixed-case labels need quotes in SQL (`select
"Plx" from gcns.selected`). If CDS's main archive is down, the files come from the NAOJ
mirror, or else the CfA's.

JMDC has one row per published measurement and no row id, so a JMDC record is a star:
its `ID1` and every row with it. Identity sync links each star to the one object with an
identifier that normalizes like its `ID1`, or else like the name a publication used
(`ID2`), and leaves it unlinked when no object, or several, match. JMDC creates no objects.
Run `pnpm ingest identity` after loading it.

JSDC (`jsdc.stars`, 465,877 rows) is `jsdc_v2.dat`: one angular diameter per star, estimated
from its photometry and spectral type, not measured. A record is a star, keyed by `Name`,
which is SIMBAD's main identifier for the brightest stars (`* alf Ori`) and otherwise an HD,
TYC, BD or other designation, as SIMBAD wrote it when the catalog was made. Identity sync
links each star to the one object with an identifier that normalizes like its name and lies
within 10 arcmin of JSDC's J2000 position, and leaves it unlinked otherwise. JSDC creates no
objects. Run `pnpm ingest identity` after loading it. The file declares `-1` as null but
never writes it.

The literature compilation (`curated/literature.toml`) is written by hand: values for
well-known stars that the catalogs miss or can't place, each copied from the paper its
bibcode names. Their names are in the curated names (below). The file's header gives the
rules.
Where papers disagree, the order of a star's values is the decision: the API takes the
first usable one of each kind, by the header's Precedence rules, not the most precise.
`pnpm ingest literature` checks every value, and that a star's preprint comes after the
published values of its kind, then loads `literature.entries` (one row per value, in the
file's order, with its quantity and unit). Its release is the date and the start of the
file's checksum, so loading an unchanged file is skipped. Identity sync links each star by
its `name`, so run `pnpm ingest identity` after loading it. A star that links to nothing is
logged as a warning: its name is probably misspelled.

The curated names (`curated/names.toml`) are written by hand too: the names people know
objects by, where SIMBAD lacks them or canonical naming would pass them over (Lalande 21185
for SIMBAD's LAL 21185, Cygnus X-1, Tabby's Star, the Sombrero Galaxy). An entry names its
object by `name`, an identifier no other object has, and gives a `display_name`, its
canonical name, or `aliases`, which resolve to it without renaming it. The file's header
gives the rules. `pnpm ingest names` checks it (no name given twice, nor to two objects) and
loads `names.entries`, one row per name; its release is named as the literature
compilation's. Identity sync links each entry and adds its names as identifiers (namespaces
`display_name` and `popular_name`, method `curated_display_name` or `curated_alias`), and
the type of an entry that sets one, so run `pnpm ingest identity` after loading it. It logs
an entry that links to no single object and an alias that already resolves to its object. A
name another object has goes to the entry's object, which resolution puts first.

The Solar System compilation (`curated/solar_system.toml`) is written the same way: the
Sun's planets, which no hosted catalog lists, with values copied from their sources: their
mean, equatorial and polar radii, from the IAU working group's report (Archinal et al. 2018,
Table 4), and their orbits' semi-major axes, eccentricities and periods, from JPL's pages.
Those have no bibcode, so each names its source by `reference` and `url` instead. The Sun's
own entry holds IAU 2015 Resolution B3's nominal luminosity and temperature.
`pnpm ingest solar-system` checks every value as the literature compilation's are
(`sources/curated.py`) and loads `solar_system.bodies` and `solar_system.entries`. Identity
sync gives each planet an object of its own, named as the file names it, with an `orbits`
relation to the body its `orbits` names, and links the Sun's entry, which orbits nothing, to
CNS5's Sun, so run `pnpm ingest identity` after loading it.

Hipparcos (`hipparcos.stars`, 117,955 rows) is the 2007 new reduction, `hip2.dat`: its
astrometry at epoch J1991.25, positions in radians, with the 1997 catalogue's Hp, B-V and
V-I. It holds what Gaia lacks, the parallaxes and magnitudes of the brightest stars.
- The file has no null marker. A star with no color has zeros in `B-V`, `e_B-V` and `V-I`
  together (1,143 rows), and about 4,000 parallaxes are zero or negative. The table keeps
  them as written; the API tells them apart.
- The weight matrix (`UW`, 15 values a row) isn't loaded: its format isn't one the ReadMe
  parser reads.
- Identity sync links each star to the one object with its HIP number, ours or SIMBAD's,
  and creates no objects. Run `pnpm ingest identity` after loading it.

`planet_host_dr4` holds Gaia DR4's parallax of each planet host, copied from the builds on R2
so that a planet search gives a host its own page's distance
([planet_hosts.py](src/arcosmos_ingest/planet_hosts.py)). The identity command fills in whichever
hosts have none yet, after its sync, and `pnpm ingest planet-hosts` does it alone. It reads R2.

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
first run takes everything (about 22 million objects, 70 million identifiers and 43
million magnitudes, a few hundred queries run one at a time), and later runs take only what changed since the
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
them). The tables take roughly 25 to 30 GB with indexes (the magnitudes about 5 GB of
it, at 112 bytes a row), and building a release needs
room for a second copy; the superseded release's tables are dropped once a new one is
active. Computing the lookup key for every identifier takes up to an hour on the first
load (about 44 µs each, parallelized where PostgreSQL can). Later releases only key new
identifiers.

Tables, in schema `simbad`: `basic`, `ident` (with `normalized` and `namespace`),
`otypes`, `h_link`, `flux`, `otypedef` and `merges` (objects that vanished upstream and
their successors). SIMBAD's column names, units and descriptions are kept as published.

`flux` holds SIMBAD's magnitudes in U, B, V, R, I, J, H and K only (`FLUX_FILTERS`), a
row per object and band, with its error, quality grade, system (`V` Vega, `A` AB, often
blank) and bibcode. Gaia G, SDSS ugriz and JWST's bands are left out. A table added to the
harvest, as `flux` was on 2026-12-04, needs no `--full`: the next delta fetches it whole
(`_added_tables`) and takes only what changed of the others.

SIMBAD is published under the ODbL 1.0. Credit it as `catalogs.citation` says, and note
that a database derived from it that we make public must be offered under the ODbL too.
This code is how we offer ours (`/sources/simbad` says so), so it has to stay public.

## Gaia DR3 subset

`pnpm ingest gaia-tiles --build <name>` writes every Gaia DR3 source, in the 33 columns
listed in [gaia_tiles.py](src/arcosmos_ingest/gaia_tiles.py), to R2 as HATS Parquet tiles
under `catalogs/gaia/dr3/<name>/`. The Worker reads them from there. It needs the R2
settings, since nothing else reads the tiles. The current build is `v2`.

```sh
pnpm ingest gaia-tiles --build v3               # a new build: all 2,016 tiles
pnpm ingest gaia-tiles --build v3 --reuse v2    # the same, copying v2's tiles where it can
pnpm ingest gaia-tiles --build test-1 --tile 2:109 --tile 5:7207
                                                # only these tiles, published as partial
```

- **The source** is the public HATS copy of DR3 on AWS Open Data, which is free to read.
  Only the subset's column chunks are downloaded, about 300 GB of its 765 GB.
- **The source has two faults,** found by checking build v1 against ESA's archive and bulk
  files:
  - It holds every row of ESA's `GaiaSource_029489-029738.csv.gz` three times, 511,038
    sources in all. Each tile keeps one row per `source_id`, after checking the copies are
    identical, so a build holds DR3's 1,811,709,771 sources. metadata.json records the rows
    dropped.
  - Its doubles (ra, dec, parallax, pmra, pmdec) were rounded when it was imported. About
    one value in five differs from ESA's in the last digits, at most about 0.002% of its own
    error. They are kept as the copy holds them. Every other column matches ESA exactly.
- **Output** is about 205 GB.
- **Speed:** on a 950 Mbps line a build converts about 28 tiles a minute, roughly 75
  minutes in all. Adding `--workers` beyond the default 8 didn't make it faster.
- **Disk:** tiles pass through `data/gaia/` a few at a time and are deleted once
  uploaded, so a build needs little disk.
- **Resuming:** run the same command again. Each uploaded tile records its source file's
  ETag and the layout's fingerprint, and tiles that match are skipped. A tile that fails
  is logged, and the build isn't published until a rerun completes it.
- **Reusing a build:** `--reuse` copies an earlier build's tile inside R2 instead of
  converting it, if both were made from the same source file with the same layout. The
  tile's `source_id` and `_healpix_29` columns are read first, and it must pass the checks
  a converted tile passes, one row per source included.
  - v2 was made this way. It copied 2,010 of v1's tiles and converted the 6 that held
    duplicates.
  - A change to the columns or the layout changes every tile, so reuse saves nothing then.
- **Registering:** `pnpm ingest gaia-release --build <name>` records the catalog in
  PostgreSQL: its name and citation, a release named `dr3-<name>`, and the columns'
  documentation, read from the build's `metadata.json`. It loads no rows. The API needs it to
  describe and cite Gaia DR3, and reads the build named in `api/src/v1/gaia-sources.ts`, so
  change that when registering another build.
- **Publishing:** `partition_info.csv` and `metadata.json` are written last, once the build
  holds DR3's 1,811,709,771 sources from the source's 1,812,731,847 rows. The Worker
  refuses a build without them, and the job refuses to write to a build that has them, so
  a published build never changes.

## Gaia DR4 subset

`pnpm ingest gaia-dr4-tiles --build <name> --stage <dir>` builds two things on R2 from ESA's
own bulk files, in DR3's layout:

- **core tiles** of every `gaia_source` row (2,000,033,276) in 44 columns, under
  `catalogs/gaia/dr4/<name>/`;
- **an aligned companion** of astrophysical parameters, mostly from `ap_xp`, under
  `catalogs/gaia/dr4-ap/<name>/`.

[GAIA_DR4.md](../GAIA_DR4.md) is the plan: what is taken and why, the layout, the identity
rules and the warnings. The code is [gaia_dr4.py](src/arcosmos_ingest/gaia_dr4.py).

```sh
pnpm ingest gaia-dr4-tiles --build v1 --stage G:/arcosmos-gaia/dr4-stage
pnpm ingest gaia-dr4-tiles --build test-2 --stage G:/arcosmos-gaia/dr4-stage --region 233 --region 03210
                                    # only these ESA regions, published as partial
```

- **The source** is `https://cdn.gea.esac.esa.int/Gaia/gdr4/`. Files are listed through the
  bucket behind the CDN, and every ranged read carries the listing's ETag, so a file that
  changes mid-build fails with a 412 instead of mixing versions.
- **Regions:** ESA splits every table into the same 1,788 regions, HEALPix pixels at orders
  2 to 6. Each becomes one tile.
- **Two passes.**
  1. Each region is read (only the needed columns), joined and split onto the stage. ESA
     groups rows by the pixel their `source_id` encodes, and the few whose position lies in
     another region (about 0.003%) are set aside as strays.
  2. Each tile takes its strays, is checked and is uploaded. The stage is emptied once both
     builds are published.
- **Disk:** the stage holds every tile until the end, up to about 440 GB, so put it on G:.
  The job checks the free space first.
- **Resuming:** run the same command again. A staged region whose source files and layout
  match isn't read again, and an uploaded tile whose sources, strays and layout match is
  skipped.
- **Publishing:** `partition_info.csv`, `provenance.json` and then `metadata.json`, the core
  before the companion, once the core holds 2,000,033,276 sources. `provenance.json` lists
  every source file with its ETag and the counts behind the build.
- **The DR3-to-DR4 links** (`pnpm ingest gaia-dr4-links --build v1`, `build_links`) list
  the DR3 sources whose probable DR4 match (`dr3_neighbourhood`) carries another number.
  - It reads the 27.8 GB table once, in about 4 minutes, and writes about 560 MB.
  - Rows are partitioned by the pixel the DR3 id encodes and sorted by DR3 id, for the API to
    look one up in a single row group.
  - A DR3 source matched by two or more renumbered DR4 sources is left out, and counted.
- **Registering:** `pnpm ingest gaia-release --release dr4 --build v1 --links v1` records the
  `gaia-dr4` catalog.
  - It records the license, the citation, the columns of both builds as the tables
    `gaia_source` and `astrophysical_parameters`, and the links build's counts.
  - It reads the builds' `metadata.json`, so the builds must be published.
  - The API reads the builds named in `api/src/v1/gaia-sources.ts`.
- **The API's test fixture** of DR4 rows (`api/test/fixtures/gaia-dr4-build.ts`) is generated
  from the published builds by `uv run --project ingest python
  api/test/fixtures/gaia-dr4-build.py`.

### Exoplanet candidates

`pnpm ingest gaia-dr4-candidates` loads Gaia DR4's 9,595 exoplanet candidates into
PostgreSQL, as the catalog `gaia-dr4-exoplanet-candidates` (schema `gaia_dr4_candidates`).
It also loads the rows of the tables behind them that are about the candidates' sources:
orbits, masses, transits and ESA's validation. [GAIA_DR4.md](../GAIA_DR4.md) (Exoplanet
candidates) says what each table holds and how the API uses it. The code is
[gaia_dr4_candidates.py](src/arcosmos_ingest/sources/gaia_dr4_candidates.py).

- **From ESA:** the list and the ten other tables, each read whole from the bulk repository
  (about 3.1 GB) and filtered to the candidates' sources. Only the rows kept are retained.
- **From our DR4 build:** `hosts`, each candidate's source from the core and companion tiles
  of `v1` (`HOST_BUILD`). Each is looked for in the tile its id points to, then in the
  rings around it. This reads the id columns of about 1,300 tiles and takes about 5 minutes.
- **Renumbered DR3 ids:** a source not found under its number is looked up in the links
  build (`HOST_LINKS_BUILD`) as a DR3 id. The 9 candidates ESA lists by a DR3 id are found
  this way, and `hosts.found_by` says how each source was found.
- **The DR3 source of an unlinked host's number:** for each host with no `dr3_source_id`,
  `hosts` carries the DR3 source of its own number from our DR3 build `v2`
  (`HOST_DR3_BUILD`), found the same way: its position, proper motion, parallax and G as
  `same_number_dr3_*`, and `same_number_dr3_renumbered_to` when the links give that DR3
  source to another DR4 source. The API decides from these whether the two are one source
  (GAIA_DR4.md, Identity). On 2026-12-13, 629 of the 643 such hosts had one, and none was
  renumbered.
- **Checks before publishing:** every candidate has one host, and every other table's rows
  are about a host.
- **A run** took about 9 minutes on the desktop on 2026-12-13, 2 of them reading the links
  for the same-number DR3 sources. It needs the R2 credentials,
  for the builds. `--refresh` downloads ESA's files again.

## Gaia slices and octrees, for the Milky Way map

The Milky Way map (`/apps/milky-way`) is being built to draw the whole catalog in 3D. Its
renderer is developed against local files first, made by two commands. Neither touches the
database.

```sh
pnpm ingest gaia-slice --release dr4 --out G:/arcosmos-gaia/dr4-slice --workers 6
pnpm ingest gaia-octree --slice G:/arcosmos-gaia/dr4-slice --out D:/arcosmos-gaia/octree-dr4-20kpc --max-distance 20000
```

- **`gaia-slice`** reads a build on R2 (`--release`, `dr3` or `dr4`; `--build`, default
  the release's current one) and keeps the stars a 3D map can place, one Parquet shard per
  tile under `shards/` ([gaia_slice.py](src/arcosmos_ingest/gaia_slice.py) documents both).
  - **Gaia DR3:** parallax ≥ `--min-parallax-over-error` (5) times its error, with no
    zero-point correction, in 11 columns.
  - **Gaia DR4** (GAIA_DR4.md, "How the apps use it"): by the corrected parallax
    (parallax − `tentative_parallax_bias`) where that is at least 5 times its error and the
    astrometry isn't flagged unreliable; else by GSP-Phot's `distance_gspphot`, unless
    DSC-Combmod classes the source as a quasar or a galaxy. It reads the core build and the
    companion's GSP-Phot distances, extinctions and class probabilities, and adds
    `distance`, `distance_lower`, `distance_upper` (pc) and `model_distance`.
  - **`--max-distance`** drops stars placed farther; by default nothing is dropped, so the
    octree can choose its own limit without a new download.
  - **Resuming:** a rerun resumes, and other settings need another directory. A read that
    breaks mid-stream is retried, and a rerun picks up any tile that still failed.
  - **Counts:** every row is counted by parallax and parallax over error (DR4's corrected),
    whatever the cut, and DR4's placed stars by distance and how they were placed.
    `summary.json` adds them up for the whole catalog.
- **`gaia-octree`** builds the octree the app streams ([gaia_octree.py](src/arcosmos_ingest/gaia_octree.py)
  documents the format).
  - **Frame:** heliocentric galactic cartesian, in parsecs, the map's own axes.
  - **The root cube** has the Sun a third of the way along each axis, not at its middle, so
    the Sun is never on a face of a node. Centered, it was a corner of eight nodes at every
    level: each large node around the starting camera held a few stars beside it, the app
    takes a node whole by its brightest star, and from there the full DR4 octree could draw
    only stars brighter than about G = 3.3 (`gaia_octree.py`, `build`).
  - **Nodes:** each node holds the `--capacity` (32,768) most luminous stars of its cube
    that no ancestor holds, brightest first. A star is a 20-byte record in `nodes/<key>.bin`,
    and its source_id is in `ids/<key>.bin`. A DR4 octree also has `dr3/<key>.bin`, each
    star's DR3 counterpart, by which the app hides the stars it draws itself.
  - **`--max-distance`** leaves out the slice's stars placed farther. The index records the
    resulting cut (`cut`) beside the slice's (`source.cut`).
  - **Index:** `index.json` lists every node with its own and its subtree's totals.
  - **Out of core:** a subtree larger than 20 million stars is split on disk, so memory
    stays at a few GB whatever the slice's size. `test_gaia_octree.py` checks that this
    gives exactly the in-memory result, for both releases.
  - **Disk:** the split files sit in the output directory's `_work/`, about 38 bytes a star
    (Parquet's LZ4 hardly compresses them), and the octree takes about 36 (20 for the
    record, 8 for each id). A star is in one or the other, so the output directory peaks
    at about 38 bytes a star and ends at 36. Each level split on disk rewrites every star
    below it, so put the output on an SSD: on a hard drive the seeking dominates. The slice
    is read once, in order, and can stay on a hard drive.
- **Drawing it:** put the octree's directory in `frontend/.env.local` as
  `GAIA_OCTREE_DIR=D:/arcosmos-gaia/octree-dr4-20kpc`, and `pnpm dev` serves it to the Milky
  Way map at `/gaia-octree`. The app reads the release from `index.json`.
- **Hosting it:** in production the app reads the octree from the public bucket
  `arcosmos-octree`, at `https://octree.arcosmos.space`, through Cloudflare's cache (Cost
  guardrails, in AGENTS.md). `gaia-octree-upload` puts it there
  ([gaia_octree_upload.py](src/arcosmos_ingest/gaia_octree_upload.py)):

  ```sh
  pnpm ingest gaia-octree-upload --octree D:/arcosmos-gaia/octree-dr4-20kpc --prefix gaia/dr4/v1
  ```

  - **Checked first:** every file must hold the bytes the index says before any is sent.
    `index.json` goes last, and `robots.txt` at the bucket's root keeps crawlers off the
    hostname.
  - **Immutable:** each file is stored with `Cache-Control: public, max-age=31536000,
    immutable`, so the prefix ends in a version. A new build goes under a new version, and
    the app's `FIELD_BASE` with it. An object already there with other bytes (its ETag is
    the MD5) stops the upload.
  - **Resuming:** a rerun sends only what's missing. `--dry-run` checks the octree and
    counts what would go.
  - **Credentials:** those of `ingest/.env`, whose R2 token must include the bucket.
  - **CORS:** the bucket's rule (`octree-cors.json`) lets only the site and the labs' host
    (labs.arcosmos.space, whose scale lab draws the Milky Way map) read it from a browser.
    From `api/`:
    `npx wrangler r2 bucket cors set arcosmos-octree --file ../ingest/octree-cors.json`.
  - **Cost:** the DR4 octree is 300,994 files, 34.9 GB. That is about 301,000 Class A
    writes, within R2's free million a month, and $0.52 a month of storage.

The builds on the desktop:

| | Gaia DR3, 1 kpc | Gaia DR4, 20 kpc |
| --- | --- | --- |
| Slice | 64,481,316 stars, 4.8 GB; about 30 min at 880 Mbps | 998,366,246 stars, 113 GB; 62 min at about 800 Mbps |
| Octree | 64,481,316 stars, 7,029 nodes over 8 levels, 1.29 GB of records, a 478 KB index, 1.3 min | 968,637,492 stars, 100,331 nodes over 12 levels, 19.4 GB of records (34.9 GB with both ids' files), a 7.3 MB index, 62 min on an NVMe SSD |
| Directories | `G:/arcosmos-gaia/dr3-1kpc-poe5`, `octree-1kpc` | `G:/arcosmos-gaia/dr4-slice` (a hard drive), `D:/arcosmos-gaia/octree-dr4-20kpc` (an NVMe SSD) |

## The fixture database

```sh
pnpm ingest fixture-extract   # DATABASE_URL's rows that db/fixture/selection.toml names -> db/fixture/catalogs.tar.xz
pnpm ingest fixture-load      # replace FIXTURE_DATABASE_URL's contents with them, migrated and synced
```

CI runs the API's integration tests on it. AGENTS.md (The fixture database) says when to extract
again.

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
