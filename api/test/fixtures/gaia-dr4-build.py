"""Writes gaia-dr4-build.ts: a tiny Gaia DR4 build for the API's tests, in the layout the
ingest writes to R2, from real rows of the published builds.

    uv run --project ingest python api/test/fixtures/gaia-dr4-build.py

It reads catalogs/gaia/dr4/<build>, dr4-ap/<build> and dr4-links/<build> through the R2
settings in ingest/.env, and keeps, in row groups of 8:
  - core and companion rows around Proxima Centauri's DR4 source, around the DR4 counterpart
    of Gaia DR3 5255978086921291648 (a nearby star no stored object stands for), and around
    one DR4 source that DR4 renumbered;
  - the links rows around that renumbered source's DR3 id;
  - core and companion rows around Stein 2051 B's DR4 source, which ESA's cross-match gives
    no DR3 counterpart, and the rows of DR3 build v2 around the DR3 source of its number,
    which is the same star (same_source_id_and_position), in `dr3/`. gaia-fixture.ts adds
    that tile to the DR3 fixture's (gaia-build.ts) when the DR4 builds are served.
Each DR4 build keeps its real metadata.json, with only the fixture's tiles listed, and its
whole partition_info.csv, so the reader finds tiles as it does in production. The DR3 tile
comes with its own tile record (`dr3/tiles.json`) and partition line.
"""

from __future__ import annotations

import base64
import io
import json
import sys
import time
from pathlib import Path

import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

from arcosmos_ingest.config import load_config
from arcosmos_ingest.gaia_dr4 import COMPANION_ROOT, CORE_ROOT, LINKS_ROOT, region_tile
from arcosmos_ingest.gaia_tiles import OUTPUT_ROOT as DR3_ROOT
from arcosmos_ingest.gaia_tiles import Tile
from arcosmos_ingest.rawstore import open_raw_store

BUILD = "v1"
DR3_BUILD = "v2"
PROXIMA_DR3 = 5853498713190525696
UNNAMED_DR3 = 5255978086921291648
# Stein 2051 B: its DR4 source has an orbital solution and no dr3_source_id, and the DR3
# source of the same number is the same star, 2.3 mas from it once moved to J2017.5.
SAME_NUMBER = 470826482637310848
HALF = 12      # rows kept each side of a target
GROUP = 8      # rows per row group, as the DR3 fixture

store = open_raw_store(load_config())


def get(key: str, start: int | None = None, end: int | None = None) -> bytes:
    for attempt in range(8):
        try:
            extra = {"Range": f"bytes={start}-{end - 1}"} if start is not None else {}
            return store.client.get_object(Bucket=store.bucket, Key=key, **extra)["Body"].read()
        except Exception:  # R2 reads from the desktop stall now and then
            time.sleep(1 + attempt)
    raise RuntimeError(f"can't read {key}")


class RangeFile(io.RawIOBase):
    """An R2 object read lazily, a range at a time, for pyarrow."""

    def __init__(self, key: str):
        self.key, self.pos = key, 0
        self.size = store.head(key)["ContentLength"]

    def readable(self): return True
    def seekable(self): return True
    def tell(self): return self.pos

    def seek(self, offset, whence=0):
        self.pos = offset if whence == 0 else self.pos + offset if whence == 1 else self.size + offset
        return self.pos

    def readinto(self, buffer):
        end = min(self.pos + len(buffer), self.size)
        if end <= self.pos:
            return 0
        data = get(self.key, self.pos, end)
        buffer[:len(data)] = data
        self.pos += len(data)
        return len(data)


def tile_of(partitions: set[Tile], pixel12: int) -> Tile:
    for order in range(12, -1, -1):
        tile = Tile(order, pixel12 >> (2 * (12 - order)))
        if tile in partitions:
            return tile
    raise ValueError(f"no tile holds pixel {pixel12}")


def window(partitions: set[Tile], source_id: int) -> tuple[Tile, pa.Table, pa.Table]:
    """The core and companion rows around a DR4 source, searched in the tile its id points to."""
    tile = tile_of(partitions, source_id >> 35)
    core = pq.ParquetFile(RangeFile(f"{CORE_ROOT}/{BUILD}/{tile.relative_path}"))
    lo, hi = (source_id >> 35) << 34, ((source_id >> 35) + 1) << 34
    index = core.schema_arrow.get_field_index("_healpix_29")
    for g in range(core.metadata.num_row_groups):
        stats = core.metadata.row_group(g).column(index).statistics
        if stats.max < lo or stats.min >= hi:
            continue
        ids = core.read_row_group(g, columns=["source_id"])["source_id"].to_pylist()
        if source_id in ids:
            i = ids.index(source_id)
            rows = core.read_row_group(g)
            companion = pq.ParquetFile(RangeFile(f"{COMPANION_ROOT}/{BUILD}/{tile.relative_path}")).read_row_group(g)
            start = max(0, i - HALF)
            return tile, rows.slice(start, 2 * HALF + 1), companion.slice(start, 2 * HALF + 1)
    raise ValueError(f"Gaia DR4 {source_id} isn't in {tile.relative_path}")


def dr3_window(partitions: set[Tile], source_id: int) -> tuple[Tile, pa.Table]:
    """The rows of DR3 build v2 around a DR3 source, searched in the tile its id points to."""
    tile = tile_of(partitions, source_id >> 35)
    rows = pq.ParquetFile(RangeFile(f"{DR3_ROOT}/{DR3_BUILD}/{tile.relative_path}"))
    lo, hi = (source_id >> 35) << 34, ((source_id >> 35) + 1) << 34
    index = rows.schema_arrow.get_field_index("_healpix_29")
    for g in range(rows.metadata.num_row_groups):
        stats = rows.metadata.row_group(g).column(index).statistics
        if stats.max < lo or stats.min >= hi:
            continue
        ids = rows.read_row_group(g, columns=["source_id"])["source_id"].to_pylist()
        if source_id in ids:
            i = ids.index(source_id)
            start = max(0, i - HALF)
            return tile, rows.read_row_group(g).slice(start, 2 * HALF + 1)
    raise ValueError(f"Gaia DR3 {source_id} isn't in {tile.relative_path}")


def dr4_of(partitions: set[Tile], dr3: int, links_rows: pa.Table | None = None) -> int:
    """The DR4 source a DR3 one probably is, as the API finds it."""
    _, core, _ = window(partitions, dr3)
    match = core.filter(pc.equal(core["source_id"], dr3))
    if match.num_rows and match["dr3_source_id"][0].as_py() == dr3:
        return dr3
    raise ValueError(f"Gaia DR3 {dr3} kept no number in DR4; pick another target")


def write(table: pa.Table, group: int) -> tuple[bytes, dict]:
    encodings = {f.name: "BYTE_STREAM_SPLIT" for f in table.schema if pa.types.is_floating(f.type)}
    encodings |= {n: "DELTA_BINARY_PACKED" for n in ("source_id", "_healpix_29", "dr3_source_id")
                  if n in table.column_names}
    strings = [f.name for f in table.schema if pa.types.is_string(f.type)]
    sink = io.BytesIO()
    pq.write_table(table, sink, row_group_size=group, compression="snappy",
                   use_dictionary=strings or False, column_encoding=encodings, write_statistics=True)
    body = sink.getvalue()
    meta = pq.read_metadata(io.BytesIO(body))
    return body, {"rows": meta.num_rows, "row_groups": meta.num_row_groups, "bytes": len(body),
                  "footer_bytes": meta.serialized_size}


def main(out: Path) -> None:
    partition_text = get(f"{CORE_ROOT}/{BUILD}/partition_info.csv").decode()
    partitions = {Tile(int(o), int(n)) for o, n in
                  (line.split(",") for line in partition_text.strip().splitlines()[1:])}
    files: dict[str, bytes] = {}

    # A renumbered source near Proxima: the first links row of the tile Proxima's DR3 id is in.
    links_tile = tile_of(partitions, PROXIMA_DR3 >> 35)
    links = pq.read_table(io.BytesIO(get(f"{LINKS_ROOT}/{BUILD}/{links_tile.relative_path}")))
    renumbered_dr3, renumbered_dr4 = links["dr3_source_id"][0].as_py(), links["source_id"][0].as_py()

    targets = {"proxima": dr4_of(partitions, PROXIMA_DR3), "unnamed": dr4_of(partitions, UNNAMED_DR3),
               "renumbered": renumbered_dr4, "same_number": SAME_NUMBER}
    by_tile: dict[Tile, list[tuple[pa.Table, pa.Table]]] = {}
    for name, source_id in targets.items():
        tile, core, companion = window(partitions, source_id)
        by_tile.setdefault(tile, []).append((core, companion))
        if name == "same_number":
            same_tile = tile
            row = core.filter(pc.equal(core["source_id"], source_id))
            if row["dr3_source_id"][0].as_py() is not None:
                raise ValueError(f"Gaia DR4 {source_id} has a dr3_source_id; pick another target")

    tiles = {"dr4": [], "dr4-ap": []}
    dr4_only = None
    for tile, parts in sorted(by_tile.items(), key=lambda t: t[0].relative_path):
        core = pa.concat_tables([c for c, _ in parts])
        companion = pa.concat_tables([a for _, a in parts])
        both = pa.Table.from_arrays(core.columns + companion.drop_columns(["source_id"]).columns,
                                    names=core.column_names + companion.column_names[1:])
        unique = pc.index_in(both["source_id"], value_set=pc.unique(both["source_id"]))
        _, first = __import__("numpy").unique(unique.to_numpy(), return_index=True)
        both = both.take(sorted(first)).sort_by([("_healpix_29", "ascending"), ("source_id", "ascending")])
        core_t = pa.Table.from_arrays(both.select(core.column_names).columns, schema=core.schema)
        companion_t = pa.Table.from_arrays(both.select(companion.column_names).columns, schema=companion.schema)
        for kind, table in (("dr4", core_t), ("dr4-ap", companion_t)):
            body, record = write(table, GROUP)
            files[f"{kind}/{tile.relative_path}"] = body
            tiles[kind].append({"path": tile.relative_path, "region": "", **record})
        if dr4_only is None and tile != same_tile:
            nulls = core_t.filter(pc.is_null(core_t["dr3_source_id"]))
            dr4_only = nulls["source_id"][0].as_py() if nulls.num_rows else None

    for kind, root in (("dr4", CORE_ROOT), ("dr4-ap", COMPANION_ROOT)):
        metadata = json.loads(get(f"{root}/{BUILD}/metadata.json"))
        metadata.update(status="fixture: only the listed tiles are present", tiles=tiles[kind],
                        rows=sum(t["rows"] for t in tiles[kind]))
        files[f"{kind}/metadata.json"] = json.dumps(metadata).encode()
        files[f"{kind}/partition_info.csv"] = partition_text.encode()

    i = links["dr3_source_id"].to_pylist().index(renumbered_dr3)
    body, record = write(links.slice(max(0, i - 4), 9), 4)
    files[f"dr4-links/{links_tile.relative_path}"] = body
    metadata = json.loads(get(f"{LINKS_ROOT}/{BUILD}/metadata.json"))
    metadata.update(status="fixture: only the listed tiles are present", source={},
                    tiles=[{"path": links_tile.relative_path, **record}], rows=record["rows"])
    files["dr4-links/metadata.json"] = json.dumps(metadata).encode()
    files["dr4-links/partition_info.csv"] = partition_text.encode()

    # The DR3 source of the same number, from DR3 build v2, with its tile's record and line.
    dr3_lines = get(f"{DR3_ROOT}/{DR3_BUILD}/partition_info.csv").decode().strip().splitlines()
    dr3_partitions = {Tile(int(o), int(n)) for o, n, *_ in (line.split(",") for line in dr3_lines[1:])}
    dr3_tile, dr3_rows = dr3_window(dr3_partitions, SAME_NUMBER)
    body, record = write(dr3_rows, GROUP)
    files[f"dr3/{dr3_tile.relative_path}"] = body
    files["dr3/tiles.json"] = json.dumps([{"path": dr3_tile.relative_path, **record}]).encode()
    files["dr3/partition_info.csv"] = "\n".join(
        [dr3_lines[0], f"{dr3_tile.order},{dr3_tile.npix},{record['rows']}", ""]).encode()

    lines = [
        "// A tiny build of Gaia DR4 (core, companion and DR3-to-DR4 links), in the layout the ingest",
        "// writes to R2: real rows of build v1 around Proxima Centauri's DR4 source, around the DR4",
        "// counterpart of Gaia DR3 5255978086921291648, around one renumbered source, and around",
        "// Stein 2051 B's DR4 source, with DR3 build v2's rows around the DR3 source of its number,",
        "// in row groups of 8. Generated by gaia-dr4-build.py; don't edit.",
        "// Each file's bytes are base64, keyed by its build (dr4, dr4-ap, dr4-links, dr3) and path.",
        f"export const PROXIMA_DR4 = {targets['proxima']}n",
        f"export const UNNAMED_DR4 = {targets['unnamed']}n",
        f"/** A Gaia DR3 source that DR4 renumbered, and its DR4 source. */",
        f"export const RENUMBERED_DR3 = {renumbered_dr3}n",
        f"export const RENUMBERED_DR4 = {renumbered_dr4}n",
        f"/** A DR4 source in the fixture with no DR3 counterpart. */",
        f"export const DR4_ONLY = {dr4_only}n",
        f"/** A DR4 source ESA gives no DR3 counterpart that is the DR3 source of its number. */",
        f"export const SAME_NUMBER = {SAME_NUMBER}n",
        "export const GAIA_DR4_FIXTURE_FILES: Record<string, string> = {",
        *[f'  "{key}":\n    "{base64.b64encode(body).decode()}",' for key, body in sorted(files.items())],
        "}",
        "",
    ]
    out.write_text("\n".join(lines))
    print(f"wrote {out}: {len(files)} files, {sum(len(b) for b in files.values()):,} bytes; "
          f"targets {targets}, DR4-only {dr4_only}")


if __name__ == "__main__":
    main(Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).with_name("gaia-dr4-build.ts"))
