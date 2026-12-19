// Gaia subset tiles on R2: cone search and source_id lookup from a Worker.
//
// Layout (written by ingest/src/arcosmos_ingest/gaia_tiles.py): HATS partitions at
// dataset/Norder=k/Dir=d/Npix=p.parquet with rows sorted by _healpix_29, plus
// partition_info.csv and metadata.json at the root of each build.
//
// A query never streams whole files. It finds the covering tiles with HEALPix
// arithmetic, reads each tile's footer once (cached per isolate), keeps only the row
// groups whose statistics can match, fetches each such row group with one ranged read,
// and decodes ra/dec first so the other columns are decoded only where rows match.
import { decompress as zstdDecompress } from 'fzstd'
import {
  parquetMetadataAsync,
  parquetScan,
  type AsyncBuffer,
  type DecodedArray,
  type FileMetaData,
  type ParquetScan,
} from 'hyparquet'
import { discPixels, index29Range, mergeRanges, pixelCentre, queryOrder, separationDeg } from './healpix.ts'
import { fileBuffer, prefetchedBuffer, type BlobStore, type IoStats } from './store.ts'

// Snappy is decoded by hyparquet's built-in JavaScript decoder.
const COMPRESSORS = {
  ZSTD: (input: Uint8Array, outputLength: number) => zstdDecompress(input, new Uint8Array(outputLength)),
}
const INDEX_COLUMN = '_healpix_29'
const ID_COLUMN = 'source_id'
/** A Gaia source_id holds the source's order-12 nested HEALPix pixel above bit 35. */
const SOURCE_ID_SHIFT = 35n
const SOURCE_ID_ORDER = 12
/** Sources can sit slightly outside the pixel their id encodes; search this far around it. */
const SOURCE_ID_SEARCH_RADIUS_DEG = 2 * (58.6 / 2 ** SOURCE_ID_ORDER)

interface TileInfo {
  path: string
  rows: number
  row_groups: number
  bytes: number
  footer_bytes: number
}

interface BuildMetadata {
  catalog: string
  release: string
  epoch: number
  frame: string
  row_group_rows: number
  compression: string
  columns: { name: string; unit: string | null; description: string }[]
  tiles: TileInfo[]
}

interface Tile {
  order: number
  npix: number
  path: string
}

interface Footer {
  metadata: FileMetaData
  groupStarts: number[]
  columnIndex: Map<string, number>
}

/** A row as JSON can carry it: 64-bit integers as strings, booleans as booleans. */
export type Row = Record<string, number | string | boolean | null>

/** Where a source's row is: its tile, the row group, and its place in the group. */
export interface SourceLocation {
  path: string
  group: number
  index: number
}

/** Where a cone scan goes on: a tile, a row group in it, and the first row not yet looked at. */
export interface ConePosition {
  tile: string
  group: number
  row: number
}

export interface ConeScanQuery {
  ra: number
  dec: number
  radiusDeg: number
  /** The most rows a page holds. */
  limit: number
  /** The most row groups a page reads; it ends early when it reaches them. */
  maxGroups: number
  /** Where the page starts, as the last page's `next` gave it; null for the first. */
  after: ConePosition | null
  /** Which rows inside the cone to keep, from the columns it names. */
  filter?: { columns: string[]; keep: (values: Record<string, DecodedArray>, index: number) => boolean }
}

/** There is no build at a prefix, as against one that's there but couldn't be read. */
export class NoGaiaBuildError extends Error {
  constructor(prefix: string) {
    super(`No Gaia tile build at ${prefix}`)
    this.name = 'NoGaiaBuildError'
  }
}

/** A position no page of this cone could have given: its tile isn't one the cone covers. */
export class ConeCursorError extends Error {
  constructor(tile: string) {
    super(`The cone covers no tile ${tile}.`)
    this.name = 'ConeCursorError'
  }
}

export interface ConeRow {
  row: Row
  /** The angle from the cone's center to the row's ra and dec, in degrees. */
  separationDeg: number
}

export interface ConeScanResult {
  rows: ConeRow[]
  /** Where the next page starts, or null when the cone has no more rows. */
  next: ConePosition | null
  stats: QueryStats
}

export interface QueryStats {
  tiles: number
  tilesNotInBuild: number
  rowGroupsInTiles: number
  rowGroupsRead: number
  rowsScanned: number
  rowsMatched: number
  rowsReturned: number
  footerRequests: number
  footerBytes: number
  dataRequests: number
  dataBytes: number
  elapsedMs: number
}

function newStats(): QueryStats {
  return {
    tiles: 0, tilesNotInBuild: 0, rowGroupsInTiles: 0, rowGroupsRead: 0, rowsScanned: 0,
    rowsMatched: 0, rowsReturned: 0, footerRequests: 0, footerBytes: 0, dataRequests: 0,
    dataBytes: 0, elapsedMs: 0,
  }
}

function toJsonValue(value: unknown): number | string | boolean | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'bigint') return value.toString()
  return value as number | string | boolean
}

export class GaiaCatalog {
  readonly prefix: string
  readonly metadata: BuildMetadata
  private readonly store: BlobStore
  private readonly partitions: Set<string>
  private readonly maxOrder: number
  private readonly tilesByPath: Map<string, TileInfo>
  private readonly footers = new Map<string, Promise<Footer>>()

  private constructor(store: BlobStore, prefix: string, metadata: BuildMetadata,
                      partitions: Set<string>, maxOrder: number) {
    this.store = store
    this.prefix = prefix
    this.metadata = metadata
    this.partitions = partitions
    this.maxOrder = maxOrder
    this.tilesByPath = new Map(metadata.tiles.map((t) => [t.path, t]))
  }

  static async open(store: BlobStore, prefix: string): Promise<GaiaCatalog> {
    const [metadataText, partitionText] = await Promise.all([
      store.getText(`${prefix}/metadata.json`),
      store.getText(`${prefix}/partition_info.csv`),
    ])
    if (!metadataText || !partitionText) throw new NoGaiaBuildError(prefix)
    const partitions = new Set<string>()
    let maxOrder = 0
    for (const line of partitionText.trim().split(/\r?\n/).slice(1)) {
      const [order, npix] = line.split(',').map(Number)
      partitions.add(`${order}/${npix}`)
      maxOrder = Math.max(maxOrder, order)
    }
    return new GaiaCatalog(store, prefix, JSON.parse(metadataText), partitions, maxOrder)
  }

  /** Output columns: everything except the internal sort index. */
  get columns(): string[] {
    return this.metadata.columns.map((c) => c.name).filter((name) => name !== INDEX_COLUMN)
  }

  async coneSearch(query: { ra: number; dec: number; radiusDeg: number; limit: number }) {
    const started = Date.now()
    const stats = newStats()
    const { ra, dec, radiusDeg, limit } = query

    // Order-29 index ranges covering the disc, to prune row groups by their statistics.
    const order = Math.max(this.maxOrder, queryOrder(radiusDeg))
    const ranges = mergeRanges(discPixels(order, ra, dec, radiusDeg).map((p) => index29Range(order, p)))

    const rows: Row[] = []
    const tiles = this.tilesForDisc(ra, dec, radiusDeg)
    stats.tiles = tiles.length
    const footerIo: IoStats = { requests: 0, bytes: 0 }
    const dataIo: IoStats = { requests: 0, bytes: 0 }

    for (const tile of tiles) {
      const info = this.tilesByPath.get(tile.path)
      if (!info) {
        stats.tilesNotInBuild += 1
        continue
      }
      const footer = await this.footer(info, footerIo)
      stats.rowGroupsInTiles += footer.metadata.row_groups.length
      const indexColumn = footer.columnIndex.get(INDEX_COLUMN)!

      for (let g = 0; g < footer.metadata.row_groups.length; g++) {
        const bounds = this.columnBounds(footer, g, indexColumn)
        if (bounds && !ranges.some(([lo, hi]) => lo <= bounds[1] && hi >= bounds[0])) continue

        const group = await this.openGroup(info, footer, g, dataIo)
        stats.rowGroupsRead += 1
        stats.rowsScanned += group.rows
        const raValues = await group.read('ra')
        const decValues = await group.read('dec')
        const matches: { index: number; separation: number }[] = []
        for (let i = 0; i < group.rows; i++) {
          const separation = separationDeg(ra, dec, raValues[i] as number, decValues[i] as number)
          if (separation <= radiusDeg) matches.push({ index: i, separation })
        }
        stats.rowsMatched += matches.length

        const wanted = matches.slice(0, Math.max(0, limit - rows.length))
        if (wanted.length) {
          const columns = await Promise.all(this.columns.map((c) => group.read(c)))
          for (const { index, separation } of wanted) {
            const row: Row = {}
            this.columns.forEach((name, c) => { row[name] = toJsonValue(columns[c][index]) })
            row.separation_arcsec = separation * 3600
            rows.push(row)
          }
        }
      }
    }

    stats.rowsReturned = rows.length
    Object.assign(stats, {
      footerRequests: footerIo.requests, footerBytes: footerIo.bytes,
      dataRequests: dataIo.requests, dataBytes: dataIo.bytes,
      elapsedMs: Date.now() - started,
    })
    return { rows, truncated: stats.rowsMatched > rows.length, stats }
  }

  /**
   * A cone, a page at a time, in the order the tiles hold their rows: tile by tile along
   * the sky (each tile is one run of order-29 HEALPix indexes), and within a tile by
   * `_healpix_29`. A page ends at `limit` rows, or once it has read `maxGroups` row groups,
   * and says where the next one starts, so a cone of any size is read in bounded steps.
   *
   * Each row group is read whole (one request), and ra and dec decoded first. A filter's
   * columns are decoded only for a group with rows inside the cone, and the rest only for a
   * group with rows that pass it.
   */
  async coneScan(query: ConeScanQuery): Promise<ConeScanResult> {
    const started = Date.now()
    const stats = newStats()
    const { ra, dec, radiusDeg, limit, maxGroups, after, filter } = query
    const order = Math.max(this.maxOrder, queryOrder(radiusDeg))
    const ranges = mergeRanges(discPixels(order, ra, dec, radiusDeg).map((p) => index29Range(order, p)))
    const tiles = this.tilesForDisc(ra, dec, radiusDeg)
      .map((tile) => ({ tile, start: index29Range(tile.order, tile.npix)[0] }))
      .sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0))
      .map(({ tile }) => tile)
    stats.tiles = tiles.length
    if (after && !tiles.some((t) => t.path === after.tile)) throw new ConeCursorError(after.tile)
    const footerIo: IoStats = { requests: 0, bytes: 0 }
    const dataIo: IoStats = { requests: 0, bytes: 0 }
    const rows: ConeRow[] = []
    let resuming = after !== null
    let next: ConePosition | null = null

    scan: for (const tile of tiles) {
      if (resuming && tile.path !== after!.tile) continue
      const info = this.tilesByPath.get(tile.path)
      if (!info) {
        stats.tilesNotInBuild += 1
        continue
      }
      const footer = await this.footer(info, footerIo)
      stats.rowGroupsInTiles += footer.metadata.row_groups.length
      const indexColumn = footer.columnIndex.get(INDEX_COLUMN)!
      const firstGroup = resuming ? after!.group : 0
      for (let g = firstGroup; g < footer.metadata.row_groups.length; g++) {
        const firstRow = resuming && g === after!.group ? after!.row : 0
        resuming = false
        const bounds = this.columnBounds(footer, g, indexColumn)
        if (bounds && !ranges.some(([lo, hi]) => lo <= bounds[1] && hi >= bounds[0])) continue
        if (stats.rowGroupsRead === maxGroups) {
          next = { tile: tile.path, group: g, row: firstRow }
          break scan
        }

        const group = await this.openGroup(info, footer, g, dataIo)
        stats.rowGroupsRead += 1
        stats.rowsScanned += group.rows - firstRow
        const raValues = await group.read('ra')
        const decValues = await group.read('dec')
        let inside: { index: number; separationDeg: number }[] = []
        for (let i = firstRow; i < group.rows; i++) {
          const separation = separationDeg(ra, dec, raValues[i] as number, decValues[i] as number)
          if (separation <= radiusDeg) inside.push({ index: i, separationDeg: separation })
        }
        if (inside.length && filter) {
          const values = Object.fromEntries(await Promise.all(
            filter.columns.map(async (c) => [c, await group.read(c)] as const)))
          inside = inside.filter(({ index }) => filter.keep(values, index))
        }
        stats.rowsMatched += inside.length
        if (inside.length === 0) continue

        const columns = await Promise.all(this.columns.map((c) => group.read(c)))
        for (const { index, separationDeg: sep } of inside) {
          const row: Row = {}
          this.columns.forEach((name, c) => { row[name] = toJsonValue(columns[c][index]) })
          rows.push({ row, separationDeg: sep })
          if (rows.length === limit) {
            // The next page starts after this row, wherever that turns out to be.
            next = index + 1 < group.rows
              ? { tile: tile.path, group: g, row: index + 1 }
              : this.groupAfter(tiles, tile.path, g, footer)
            break scan
          }
        }
      }
    }

    stats.rowsReturned = rows.length
    Object.assign(stats, {
      footerRequests: footerIo.requests, footerBytes: footerIo.bytes,
      dataRequests: dataIo.requests, dataBytes: dataIo.bytes,
      elapsedMs: Date.now() - started,
    })
    return { rows, next, stats }
  }

  /** Where the scan goes after a tile's group `g`: its next group, else the next tile's first. */
  private groupAfter(tiles: Tile[], path: string, g: number, footer: Footer): ConePosition | null {
    if (g + 1 < footer.metadata.row_groups.length) return { tile: path, group: g + 1, row: 0 }
    const following = tiles[tiles.findIndex((t) => t.path === path) + 1]
    return following ? { tile: following.path, group: 0, row: 0 } : null
  }

  /** A source's row, read as `locate` and then `rowAt`, with what it cost. */
  async bySourceId(sourceId: bigint) {
    const started = Date.now()
    const stats = newStats()
    const footerIo: IoStats = { requests: 0, bytes: 0 }
    const dataIo: IoStats = { requests: 0, bytes: 0 }
    const location = await this.search(sourceId, stats, footerIo, dataIo)
    const row = location ? await this.readRow(location, footerIo, dataIo) : null
    stats.rowsMatched = stats.rowsReturned = row ? 1 : 0
    Object.assign(stats, {
      footerRequests: footerIo.requests, footerBytes: footerIo.bytes,
      dataRequests: dataIo.requests, dataBytes: dataIo.bytes,
      elapsedMs: Date.now() - started,
    })
    return { row, stats }
  }

  /**
   * Where a source's row is, or null when Gaia DR3 has no such source. Reads only the ids
   * of the row groups that can hold it (about 0.12 MB in a build of 25,000-row groups),
   * not the rows themselves (about 3 MB): enough to know the source exists.
   */
  locate(sourceId: bigint): Promise<SourceLocation | null> {
    const io: IoStats = { requests: 0, bytes: 0 }
    return this.search(sourceId, newStats(), io, io)
  }

  /**
   * Where a source's row is, with a few of its columns read in the same request as the ids
   * (each about as small as they are): enough to follow a link without reading the row.
   */
  async locateWith(sourceId: bigint, columns: string[]): Promise<(SourceLocation & { values: Row }) | null> {
    const io: IoStats = { requests: 0, bytes: 0 }
    const found = await this.search(sourceId, newStats(), io, io, columns)
    return found as (SourceLocation & { values: Row }) | null
  }

  /**
   * The row whose `keyColumn` equals `key`, in a build sorted by that column within each
   * tile and partitioned by `pixel`, an order-12 pixel: only `columns` are read, from the one
   * row group whose statistics can hold the key. Null when no row has it.
   */
  async findSorted(key: bigint, pixel: number, keyColumn: string, columns: string[]): Promise<Row | null> {
    const tile = this.tileOf(SOURCE_ID_ORDER, pixel)
    const info = tile && this.tilesByPath.get(tile.path)
    if (!info) return null
    const io: IoStats = { requests: 0, bytes: 0 }
    const footer = await this.footer(info, io)
    const keyIndex = footer.columnIndex.get(keyColumn)
    if (keyIndex === undefined) throw new Error(`${info.path} has no column ${keyColumn}`)
    for (let g = 0; g < footer.metadata.row_groups.length; g++) {
      const bounds = this.columnBounds(footer, g, keyIndex)
      if (bounds && (key < bounds[0] || key > bounds[1])) continue
      const group = await this.openGroup(info, footer, g, io, [keyColumn, ...columns])
      const index = (await group.read(keyColumn) as BigInt64Array).indexOf(key)
      if (index < 0) continue
      const row: Row = {}
      for (const column of columns) row[column] = toJsonValue((await group.read(column))[index])
      return row
    }
    return null
  }

  /** The row at a location `locate` gave: one read of its row group. */
  rowAt(location: SourceLocation): Promise<Row> {
    const io: IoStats = { requests: 0, bytes: 0 }
    return this.readRow(location, io, io)
  }

  /**
   * Some columns of the row at a location: one read covering only their chunks, which is
   * small when the columns sit side by side in the file.
   */
  async columnsAt(location: SourceLocation, columns: string[]): Promise<Row> {
    const info = this.tilesByPath.get(location.path)
    if (!info) throw new Error(`no tile ${location.path} in this build`)
    const io: IoStats = { requests: 0, bytes: 0 }
    const footer = await this.footer(info, io)
    const group = await this.openGroup(info, footer, location.group, io, columns)
    const row: Row = {}
    for (const column of columns) row[column] = toJsonValue((await group.read(column))[location.index])
    return row
  }

  private async search(sourceId: bigint, stats: QueryStats, footerIo: IoStats,
                       dataIo: IoStats, extra: string[] = []): Promise<SourceLocation | null> {
    const pixel = Number(sourceId >> SOURCE_ID_SHIFT)

    // Rows are sorted by position, so search by position: first the row groups covering
    // the order-12 pixel the id encodes (almost always one group), then, for the few
    // sources that sit outside that pixel, the area around it.
    const centre = pixelCentre(SOURCE_ID_ORDER, pixel)
    const searches: { ranges: [bigint, bigint][]; tiles: Tile[] }[] = [
      { ranges: [index29Range(SOURCE_ID_ORDER, pixel)], tiles: [this.tileOf(SOURCE_ID_ORDER, pixel)].filter((t) => t !== null) },
      {
        ranges: mergeRanges(discPixels(SOURCE_ID_ORDER, centre.ra, centre.dec, SOURCE_ID_SEARCH_RADIUS_DEG)
          .map((p) => index29Range(SOURCE_ID_ORDER, p))),
        tiles: this.tilesForDisc(centre.ra, centre.dec, SOURCE_ID_SEARCH_RADIUS_DEG),
      },
    ]
    const searched = new Set<string>()  // tile/group pairs already read
    const tilesSeen = new Set<string>()
    let location: SourceLocation | null = null

    for (const { ranges, tiles } of searches) {
      for (const tile of tiles) {
        if (location) break
        const info = this.tilesByPath.get(tile.path)
        if (!tilesSeen.has(tile.path)) {
          tilesSeen.add(tile.path)
          stats.tiles += 1
          if (!info) stats.tilesNotInBuild += 1
        }
        if (!info) continue
        const footer = await this.footer(info, footerIo)
        const indexColumn = footer.columnIndex.get(INDEX_COLUMN)!
        for (let g = 0; g < footer.metadata.row_groups.length && !location; g++) {
          const key = `${tile.path}#${g}`
          const bounds = this.columnBounds(footer, g, indexColumn)
          if (searched.has(key)) continue
          if (bounds && !ranges.some(([lo, hi]) => lo <= bounds[1] && hi >= bounds[0])) continue
          searched.add(key)
          // The ids alone, a fifteenth of the group: a lookup of an id that doesn't exist
          // ends here, and so does one that only asks whether it does.
          const ids = await this.openGroup(info, footer, g, dataIo, [ID_COLUMN, ...extra])
          stats.rowGroupsRead += 1
          stats.rowsScanned += ids.rows
          const index = (await ids.read(ID_COLUMN) as BigInt64Array).indexOf(sourceId)
          if (index >= 0) {
            location = { path: tile.path, group: g, index }
            if (extra.length) {
              const values: Row = {}
              for (const column of extra) values[column] = toJsonValue((await ids.read(column))[index])
              location = { ...location, values } as SourceLocation
            }
          }
        }
      }
      if (location) break
    }
    for (const path of tilesSeen) {
      const info = this.tilesByPath.get(path)
      if (info) stats.rowGroupsInTiles += info.row_groups
    }
    return location
  }

  /** Every column of the row at `location`, read with the rest of its row group. */
  private async readRow(location: SourceLocation, footerIo: IoStats, dataIo: IoStats): Promise<Row> {
    const info = this.tilesByPath.get(location.path)
    if (!info) throw new Error(`no tile ${location.path} in this build`)
    const footer = await this.footer(info, footerIo)
    const group = await this.openGroup(info, footer, location.group, dataIo)
    const columns = await Promise.all(this.columns.map((c) => group.read(c)))
    const row: Row = {}
    for (const [c, name] of this.columns.entries()) row[name] = toJsonValue(columns[c][location.index])
    return row
  }

  // --- Tiles -------------------------------------------------------------------------

  /** The partition containing a pixel given at an order at least as deep as any partition. */
  private tileOf(order: number, pixel: number): Tile | null {
    for (let k = Math.min(order, this.maxOrder); k >= 0; k--) {
      const npix = Math.floor(pixel / 4 ** (order - k))
      if (this.partitions.has(`${k}/${npix}`)) {
        const path = `dataset/Norder=${k}/Dir=${Math.floor(npix / 10_000) * 10_000}/Npix=${npix}.parquet`
        return { order: k, npix, path }
      }
    }
    return null
  }

  private tilesForDisc(ra: number, dec: number, radiusDeg: number): Tile[] {
    const tiles = new Map<string, Tile>()
    for (const pixel of discPixels(this.maxOrder, ra, dec, radiusDeg)) {
      const tile = this.tileOf(this.maxOrder, pixel)
      if (tile) tiles.set(tile.path, tile)
    }
    return [...tiles.values()]
  }

  // --- Footers and row groups --------------------------------------------------------

  private footer(info: TileInfo, io: IoStats): Promise<Footer> {
    let footer = this.footers.get(info.path)
    if (!footer) {
      const file = fileBuffer(this.store, `${this.prefix}/${info.path}`, info.bytes, io)
      // One request: the footer plus its 8-byte trailer, whose size the build recorded.
      const options = { initialFetchSize: info.footer_bytes + 8 } as Parameters<typeof parquetMetadataAsync>[1]
      footer = parquetMetadataAsync(file, options).then((metadata) => {
        const groupStarts: number[] = []
        let start = 0
        for (const group of metadata.row_groups) {
          groupStarts.push(start)
          start += Number(group.num_rows)
        }
        const columnIndex = new Map<string, number>()
        metadata.row_groups[0]?.columns.forEach((c, i) => columnIndex.set(c.meta_data!.path_in_schema[0], i))
        return { metadata, groupStarts, columnIndex }
      })
      footer.catch(() => this.footers.delete(info.path))
      this.footers.set(info.path, footer)
    }
    return footer
  }

  /** Min and max of an integer column in a row group, from its statistics. */
  private columnBounds(footer: Footer, group: number, column: number): [bigint, bigint] | null {
    const statistics = footer.metadata.row_groups[group].columns[column].meta_data?.statistics
    const min = statistics?.min_value ?? statistics?.min
    const max = statistics?.max_value ?? statistics?.max
    return typeof min === 'bigint' && typeof max === 'bigint' ? [min, max] : null
  }

  /**
   * Fetch one row group with a single ranged read and decode its columns on demand. With
   * `only`, the read covers just those columns' chunks, and only they can be decoded.
   */
  private async openGroup(info: TileInfo, footer: Footer, group: number, io: IoStats, only?: string[]) {
    let start = Infinity
    let end = 0
    for (const chunk of footer.metadata.row_groups[group].columns) {
      const meta = chunk.meta_data!
      if (only && !only.includes(meta.path_in_schema[0])) continue
      const chunkStart = Number(meta.dictionary_page_offset ?? meta.data_page_offset)
      start = Math.min(start, chunkStart)
      end = Math.max(end, chunkStart + Number(meta.total_compressed_size))
    }
    const file: AsyncBuffer = fileBuffer(this.store, `${this.prefix}/${info.path}`, info.bytes, io)
    const buffer = await prefetchedBuffer(file, start, end)
    const scan: ParquetScan = await parquetScan({
      file: buffer, metadata: footer.metadata, columns: only ?? this.metadata.columns.map((c) => c.name),
      compressors: COMPRESSORS,
    })
    const rowStart = footer.groupStarts[group]
    const rows = Number(footer.metadata.row_groups[group].num_rows)
    return {
      rows,
      read: (column: string): Promise<DecodedArray> =>
        scan.readColumn({ column, rowStart, rowEnd: rowStart + rows }),
    }
  }
}
